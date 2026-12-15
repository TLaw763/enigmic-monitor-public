import NextAuth from "next-auth";
import authConfig from "@/auth.config";
import type { Session } from "next-auth";
import { upsertGoogleUser, runPostLoginHooks } from "@/lib/auth/users";
import { DEMO_VIEWER_USER_ID, isDemoMode } from "@/lib/demo/config";

const nextAuth = NextAuth({
  ...authConfig,
  callbacks: {
    async signIn({ account, profile }) {
      if (account?.provider !== "google") return false;
      const googleId = account.providerAccountId;
      const email = profile?.email;
      if (!googleId || !email) return false;
      // The account is matched by email, so the address must be one Google has verified.
      if (profile.email_verified !== true) return false;

      const user = await upsertGoogleUser({
        email,
        name: profile.name,
        image: profile.picture,
        googleId,
      });
      await runPostLoginHooks(user);
      return true;
    },
    async jwt({ token, account, profile }) {
      if (account?.provider === "google" && profile?.email) {
        const user = await upsertGoogleUser({
          email: profile.email,
          name: profile.name,
          image: profile.picture,
          googleId: account.providerAccountId,
        });
        token.userId = user.id;
      }
      return token;
    },
    session({ session, token }) {
      if (token.userId && session.user) {
        session.user.id = token.userId as string;
      }
      return session;
    },
  },
});

export const { handlers, signIn, signOut } = nextAuth;

/**
 * The signed-in session. In demo mode there is no sign-in: every visitor is
 * the seeded read-only viewer (a workspace member, never an owner).
 */
export async function auth(): Promise<Session | null> {
  if (isDemoMode()) {
    return {
      user: { id: DEMO_VIEWER_USER_ID, name: "Demo visitor", email: null },
      expires: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
    } as Session;
  }
  return nextAuth.auth();
}
