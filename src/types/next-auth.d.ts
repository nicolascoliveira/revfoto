import type { DefaultSession } from "next-auth";
import type { PlanTier } from "@prisma/client";

export type AppSessionRole = "PHOTOGRAPHER" | "SUPER_ADMIN";

declare module "next-auth" {
  interface Session {
    user: {
      id: string;
      role: AppSessionRole;
      photographerId?: string;
      adminId?: string;
      twoFactorEnabled?: boolean;
      sessionVersion?: number;
      studioName?: string | null;
      planTier?: PlanTier;
    } & DefaultSession["user"];
  }

  interface User {
    id: string;
    role: AppSessionRole;
    photographerId?: string;
    adminId?: string;
    twoFactorEnabled?: boolean;
    sessionVersion?: number;
    studioName?: string | null;
    planTier?: PlanTier;
  }
}

declare module "@auth/core/jwt" {
  interface JWT {
    role?: AppSessionRole;
    photographerId?: string;
    adminId?: string;
    twoFactorEnabled?: boolean;
    sessionVersion?: number;
    studioName?: string | null;
    planTier?: PlanTier;
  }
}
