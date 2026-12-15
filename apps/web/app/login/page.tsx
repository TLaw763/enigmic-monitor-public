import { signIn } from "@/auth";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ callbackUrl?: string; invited?: string }>;
}) {
  const { callbackUrl, invited } = await searchParams;
  const redirectTo = callbackUrl?.startsWith("/") ? callbackUrl : "/";

  return (
    <div className="mx-auto flex max-w-md flex-col gap-6 pt-16">
      <Card>
        <CardHeader>
          <CardTitle>Sign in</CardTitle>
          <CardDescription>
            {invited
              ? "Complete sign-in with the Google account that received the invite."
              : "Use your Google account to access Enigmic Monitor."}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form
            action={async () => {
              "use server";
              await signIn("google", { redirectTo });
            }}
          >
            <Button type="submit" className="w-full">
              Continue with Google
            </Button>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
