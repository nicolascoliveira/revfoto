import NextAuth, { CredentialsSignin } from "next-auth";
import Credentials from "next-auth/providers/credentials";
import Google from "next-auth/providers/google";
import type { NextAuthConfig } from "next-auth";
import {
  isGoogleOAuthConfigured,
  verifyAdminLoginCredentials,
  verifyPhotographerLoginCredentials,
} from "@/lib/auth-credentials";
import { withServiceDb } from "@/lib/db";
import { authConfig } from "@/auth.config";

export { isGoogleOAuthConfigured };

class AccountSuspendedError extends CredentialsSignin {
  code = "account_suspended";
}

class TwoFactorRequiredError extends CredentialsSignin {
  code = "two_factor_required";
}

class InvalidTwoFactorError extends CredentialsSignin {
  code = "invalid_two_factor";
}

class AdminInactiveError extends CredentialsSignin {
  code = "admin_inactive";
}

class TooManyAttemptsError extends CredentialsSignin {
  code = "too_many_attempts";
}

const providers: NextAuthConfig["providers"] = [
  Credentials({
    id: "credentials",
    name: "Credenciais do Estúdio",
    credentials: {
      email: { label: "E-mail", type: "email" },
      password: { label: "Senha", type: "password" },
      totpCode: { label: "Código 2FA", type: "text" },
    },
    async authorize(rawCredentials, request) {
      const result = await verifyPhotographerLoginCredentials(
        rawCredentials,
        request
      );
      if (!result.ok) {
        if (result.errorCode === "too_many_attempts") {
          throw new TooManyAttemptsError();
        }
        if (result.errorCode === "account_suspended") {
          throw new AccountSuspendedError();
        }
        if (result.errorCode === "two_factor_required") {
          throw new TwoFactorRequiredError();
        }
        if (result.errorCode === "invalid_two_factor") {
          throw new InvalidTwoFactorError();
        }
        return null;
      }
      return result.user;
    },
  }),
  Credentials({
    id: "admin-credentials",
    name: "Super Admin Enquadra",
    credentials: {
      email: { label: "E-mail Admin", type: "email" },
      password: { label: "Senha", type: "password" },
      totpCode: { label: "Código 2FA", type: "text" },
    },
    async authorize(rawCredentials, request) {
      const result = await verifyAdminLoginCredentials(rawCredentials, request);
      if (!result.ok) {
        if (result.errorCode === "too_many_attempts") {
          throw new TooManyAttemptsError();
        }
        if (result.errorCode === "admin_inactive") {
          throw new AdminInactiveError();
        }
        if (result.errorCode === "two_factor_required") {
          throw new TwoFactorRequiredError();
        }
        if (result.errorCode === "invalid_two_factor") {
          throw new InvalidTwoFactorError();
        }
        return null;
      }
      return result.user;
    },
  }),
];

if (isGoogleOAuthConfigured()) {
  providers.push(
    Google({
      clientId: process.env.GOOGLE_CLIENT_ID!.trim(),
      clientSecret: process.env.GOOGLE_CLIENT_SECRET!.trim(),
    })
  );
}

export const { handlers, auth, signIn, signOut } = NextAuth({
  ...authConfig,
  providers,
  callbacks: {
    ...authConfig.callbacks,
    async signIn({ user, account, profile }) {
      if (account?.provider !== "google") {
        return true;
      }

      const rawEmail = user.email ?? profile?.email;
      const emailVerified = profile?.email_verified;
      if (!rawEmail || emailVerified !== true) {
        return "/login?error=OAuthEmailNotVerified";
      }

      const normalizedEmail = rawEmail.trim().toLowerCase();
      const photographer = await withServiceDb((tx) =>
        tx.photographer.findUnique({
          where: { email: normalizedEmail },
          select: {
            id: true,
            name: true,
            studioName: true,
            email: true,
            planTier: true,
            accountStatus: true,
            twoFactorEnabled: true,
            sessionVersion: true,
          },
        })
      );

      if (!photographer) {
        const params = new URLSearchParams({
          oauth: "unregistered",
          email: normalizedEmail,
        });
        if (user.name?.trim()) {
          params.set("name", user.name.trim());
        }
        return `/cadastro?${params.toString()}`;
      }

      if (photographer.accountStatus === "SUSPENDED") {
        return "/login?suspended=1";
      }

      if (photographer.twoFactorEnabled) {
        return "/login?error=OAuthTwoFactorRequired";
      }

      user.id = photographer.id;
      user.role = "PHOTOGRAPHER";
      user.photographerId = photographer.id;
      user.name = photographer.name;
      user.email = photographer.email;
      user.studioName = photographer.studioName;
      user.planTier = photographer.planTier;
      user.twoFactorEnabled = photographer.twoFactorEnabled;
      user.sessionVersion = photographer.sessionVersion;
      return true;
    },
  },
});
