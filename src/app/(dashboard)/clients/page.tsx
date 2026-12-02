import type { Metadata } from "next";
import { ClientsManager } from "@/components/clients/clients-manager";
import { requirePhotographerSession } from "@/lib/auth-session";
import { db } from "@/lib/db";
import type { SerializedClient } from "@/app/(dashboard)/clients/actions";

export const metadata: Metadata = {
  title: "Clientes",
};

export default async function ClientsPage() {
  const { photographerId } = await requirePhotographerSession();

  const rows = await db.client.findMany({
    where: { photographerId },
    orderBy: { createdAt: "desc" },
    include: {
      proposals: {
        orderBy: { createdAt: "desc" },
        take: 10,
        select: {
          id: true,
          title: true,
          status: true,
          totalAmount: true,
          publicToken: true,
          createdAt: true,
        },
      },
      contracts: {
        orderBy: { createdAt: "desc" },
        select: {
          id: true,
          status: true,
          totalAmount: true,
          paidAmount: true,
          signedAt: true,
          proposal: { select: { title: true } },
        },
      },
      galleries: {
        orderBy: { createdAt: "desc" },
        select: {
          id: true,
          title: true,
          status: true,
          mode: true,
          extraPhotosTotalAmount: true,
          publicToken: true,
          extraPhotoOrders: {
            where: { status: { in: ["CONFIRMED", "RECEIVED"] } },
            select: { totalAmount: true },
          },
        },
      },
      _count: {
        select: {
          proposals: true,
          contracts: true,
          galleries: true,
        },
      },
    },
  });

  const initialClients: SerializedClient[] = rows.map((c) => {
    const extraPhotosRevenueBrl = c.galleries.reduce(
      (galAcc, gal) =>
        galAcc +
        gal.extraPhotoOrders.reduce(
          (ordAcc, ord) => ordAcc + Number(ord.totalAmount),
          0
        ),
      0
    );
    const contractsPaidBrl = c.contracts
      .filter((ctr) => ctr.status !== "CANCELED")
      .reduce((acc, ctr) => acc + Number(ctr.paidAmount), 0);
    const round2 = (v: number) => Math.round(v * 100) / 100;

    return {
      id: c.id,
      name: c.name,
      email: c.email,
      phone: c.phone,
      cpf: c.cpf,
      rg: c.rg,
      address: c.address,
      city: c.city,
      state: c.state,
      zipCode: c.zipCode,
      notes: c.notes,
      createdAt: c.createdAt.toISOString(),
      proposalsCount: c._count.proposals,
      contractsCount: c._count.contracts,
      galleriesCount: c._count.galleries,
      extraPhotosRevenueBrl: round2(extraPhotosRevenueBrl),
      totalLtvBrl: round2(contractsPaidBrl + extraPhotosRevenueBrl),
      proposalsHistory: c.proposals.map((p) => ({
        id: p.id,
        title: p.title,
        status: p.status,
        totalAmount: Number(p.totalAmount),
        publicToken: p.publicToken,
        createdAt: p.createdAt.toISOString(),
      })),
      contractsHistory: c.contracts.slice(0, 10).map((ctr) => ({
        id: ctr.id,
        title: ctr.proposal.title,
        status: ctr.status,
        totalAmount: Number(ctr.totalAmount),
        paidAmount: Number(ctr.paidAmount),
        signedAt: ctr.signedAt ? ctr.signedAt.toISOString() : null,
      })),
      galleriesHistory: c.galleries.slice(0, 10).map((gal) => ({
        id: gal.id,
        title: gal.title,
        status: gal.status,
        mode: gal.mode,
        extraPhotosTotalAmount: Number(gal.extraPhotosTotalAmount),
        publicToken: gal.publicToken,
      })),
    };
  });

  return <ClientsManager initialClients={initialClients} />;
}
