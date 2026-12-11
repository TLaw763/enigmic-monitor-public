import NextAuth from "next-auth";
import authConfig from "@/auth.config";
import { upsertGoogleUser, runPostLoginHooks } from "@/lib/auth/users";

export const { handlers, auth, signIn, signOut } = NextAuth({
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
