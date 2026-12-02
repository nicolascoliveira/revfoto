import { revalidatePath } from "next/cache";
import { NextResponse } from "next/server";
import { z } from "zod";
import { requirePhotographerApiSession } from "@/lib/auth-session";
import { db } from "@/lib/db";
import {
  createOrFetchEvolutionQrInstance,
  EvolutionApiError,
  getAppBaseUrl,
  getEvolutionConnectionState,
  getEvolutionInstanceName,
  isEvolutionConfigured,
  logoutEvolutionInstance,
} from "@/lib/evolution";
import {
  createQueuedNotificationLog,
  dispatchStudioNotifications,
} from "@/services/notification.service";

const whatsappPostSchema = z.object({
  action: z
    .enum(["connect", "simulate_open", "send_test"])
    .optional()
    .default("connect"),
});

async function fetchTenantLogs(photographerId: string) {
  const rows = await db.messageLog.findMany({
    where: { photographerId },
    orderBy: { sentAt: "desc" },
    take: 25,
    select: {
      id: true,
      channel: true,
      recipientPhone: true,
      recipientEmail: true,
      triggerEvent: true,
      contentSent: true,
      status: true,
      errorMessage: true,
      sentAt: true,
    },
  });

  return rows.map((row) => ({
    ...row,
    sentAt: row.sentAt.toISOString(),
  }));
}

export async function GET() {
  const guard = await requirePhotographerApiSession();
  if (!guard.ok) return guard.response;
  const { photographerId } = guard.photographer;

  const photographer = await db.photographer.findUnique({
    where: { id: photographerId },
    select: {
      id: true,
      evolutionInstanceName: true,
      evolutionConnected: true,
    },
  });

  if (!photographer) {
    return NextResponse.json(
      { error: "Fotógrafo não encontrado." },
      { status: 404 }
    );
  }

  const instanceName =
    photographer.evolutionInstanceName ||
    getEvolutionInstanceName(photographer.id);
  const evolutionConfigured = isEvolutionConfigured();

  let connected = photographer.evolutionConnected;
  let state: "open" | "connecting" | "close" = connected ? "open" : "close";

  if (evolutionConfigured) {
    try {
      const remote = await getEvolutionConnectionState(instanceName, connected);
      state = remote.state;
      const shouldBeConnected = remote.state === "open";
      if (shouldBeConnected !== connected) {
        connected = shouldBeConnected;
        await db.photographer.update({
          where: { id: photographer.id },
          data: { evolutionConnected: shouldBeConnected },
        });
        revalidatePath("/settings");
        revalidatePath("/dashboard");
      }
    } catch {
      // Mantém último estado persistido em caso de instabilidade transitória na Evolution API
    }
  } else if (photographer.evolutionConnected) {
    state = "open";
  }

  const logs = await fetchTenantLogs(photographer.id);
  const sandboxAllowed = process.env.NODE_ENV !== "production";

  return NextResponse.json({
    connected,
    state,
    instanceName,
    evolutionConfigured,
    sandboxMode: !evolutionConfigured && sandboxAllowed,
    logs,
  });
}

export async function POST(request: Request) {
  const guard = await requirePhotographerApiSession();
  if (!guard.ok) return guard.response;
  const { photographerId } = guard.photographer;

  const rawBody = await request.json().catch(() => ({}));
  const parsed = whatsappPostSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Ação inválida para integração WhatsApp." },
      { status: 400 }
    );
  }

  const photographer = await db.photographer.findUnique({
    where: { id: photographerId },
    select: {
      id: true,
      name: true,
      studioName: true,
      phone: true,
      email: true,
      evolutionInstanceName: true,
      evolutionConnected: true,
    },
  });

  if (!photographer) {
    return NextResponse.json(
      { error: "Estúdio não encontrado." },
      { status: 404 }
    );
  }

  const instanceName = getEvolutionInstanceName(photographer.id);
  const evolutionConfigured = isEvolutionConfigured();
  const sandboxAllowed = process.env.NODE_ENV !== "production";
  const { action } = parsed.data;

  if (action === "simulate_open") {
    if (!sandboxAllowed) {
      return NextResponse.json(
        {
          error:
            "Conexão WhatsApp sandbox desabilitada em ambiente de produção.",
        },
        { status: 403 }
      );
    }

    if (evolutionConfigured) {
      return NextResponse.json(
        {
          error:
            "A Evolution API real está configurada. Escaneie o QR Code com seu WhatsApp.",
        },
        { status: 400 }
      );
    }

    await db.photographer.update({
      where: { id: photographer.id },
      data: {
        evolutionInstanceName: instanceName,
        evolutionConnected: true,
      },
    });

    revalidatePath("/settings");
    revalidatePath("/dashboard");

    return NextResponse.json({
      ok: true,
      connected: true,
      state: "open",
      instanceName,
      sandboxMode: true,
      logs: await fetchTenantLogs(photographer.id),
    });
  }

  if (action === "send_test") {
    const studioName = photographer.studioName?.trim() || photographer.name;
    const job = await createQueuedNotificationLog(db, {
      photographerId: photographer.id,
      recipientRole: "PHOTOGRAPHER",
      recipientName: photographer.name,
      recipientPhone: photographer.phone,
      recipientEmail: photographer.email,
      triggerEvent: "WHATSAPP_TEST",
      subject: `Teste de disparo automático - ${studioName}`,
      messageText: `Olá ${
        photographer.name.split(" ")[0]
      }! Este é um disparo de teste da fila Enquadra Studio (${instanceName}) para validar sua integração WhatsApp / fallback por e-mail.`,
    });

    await dispatchStudioNotifications([job]);
    revalidatePath("/settings");

    return NextResponse.json({
      ok: true,
      connected: photographer.evolutionConnected,
      instanceName,
      sandboxMode: !evolutionConfigured && sandboxAllowed,
      logs: await fetchTenantLogs(photographer.id),
    });
  }

  if (!evolutionConfigured && !sandboxAllowed) {
    return NextResponse.json(
      {
        error:
          "Evolution API v2 não está configurada no .env (defina EVOLUTION_API_URL e EVOLUTION_GLOBAL_API_KEY com um servidor real). Sem a Evolution API v2 ativa, não é possível gerar um QR Code válido para escanear no WhatsApp.",
        evolutionConfigured: false,
        sandboxMode: false,
      },
      { status: 503 }
    );
  }

  try {
    const webhookUrl = `${getAppBaseUrl()}/api/webhooks/evolution`;
    const qrResult = await createOrFetchEvolutionQrInstance({
      photographerId: photographer.id,
      webhookUrl,
    });

    if (evolutionConfigured && !qrResult.qrBase64 && qrResult.state !== "open") {
      return NextResponse.json(
        {
          error:
            "A instância foi iniciada na Evolution API v2, mas o QR Code ainda não ficou pronto. Aguarde 2 segundos e clique novamente.",
        },
        { status: 502 }
      );
    }

    const isOpen = qrResult.state === "open";

    await db.photographer.update({
      where: { id: photographer.id },
      data: {
        evolutionInstanceName: qrResult.instanceName,
        evolutionConnected: isOpen,
      },
    });

    revalidatePath("/settings");
    revalidatePath("/dashboard");

    return NextResponse.json({
      ok: true,
      connected: isOpen,
      state: qrResult.state,
      instanceName: qrResult.instanceName,
      qrBase64: qrResult.qrBase64,
      pairingCode: qrResult.pairingCode,
      sandboxMode: qrResult.sandboxMode && sandboxAllowed,
      logs: await fetchTenantLogs(photographer.id),
    });
  } catch (error) {
    const message =
      error instanceof EvolutionApiError
        ? error.message
        : "Não foi possível gerar o QR Code na Evolution API v2.";
    return NextResponse.json(
      { error: message },
      { status: error instanceof EvolutionApiError ? error.status : 502 }
    );
  }
}

export async function DELETE() {
  const guard = await requirePhotographerApiSession();
  if (!guard.ok) return guard.response;
  const { photographerId } = guard.photographer;

  const photographer = await db.photographer.findUnique({
    where: { id: photographerId },
    select: { id: true, evolutionInstanceName: true },
  });

  if (!photographer) {
    return NextResponse.json(
      { error: "Estúdio não encontrado." },
      { status: 404 }
    );
  }

  const instanceName =
    photographer.evolutionInstanceName ||
    getEvolutionInstanceName(photographer.id);

  try {
    await logoutEvolutionInstance(instanceName);
  } catch {
    // Ainda desconecta localmente no painel mesmo se a instância já tiver expirado
  }

  await db.photographer.update({
    where: { id: photographer.id },
    data: {
      evolutionInstanceName: instanceName,
      evolutionConnected: false,
    },
  });

  revalidatePath("/settings");
  revalidatePath("/dashboard");

  return NextResponse.json({
    ok: true,
    connected: false,
    state: "close",
    instanceName,
  });
}

