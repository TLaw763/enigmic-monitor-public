import { isDemoMode } from "./config";
import { getDemoSessionId, getVisitorSite } from "./session";

export type DemoView =
  | { demo: false }
  | {
      demo: true;
      visitor: {
        siteId: string;
        expiresAt: Date;
        auditsUsed: number;
        uptimeChecksUsed: number;
      } | null;
    };

/** What a page needs to know to render the demo: is it one, and the visitor's site. */
export async function getDemoView(): Promise<DemoView> {
  if (!isDemoMode()) return { demo: false };
  const visitor = await getVisitorSite(await getDemoSessionId());
  return {
    demo: true,
    visitor: visitor
      ? {
          siteId: visitor.siteId,
          expiresAt: visitor.expiresAt,
          auditsUsed: visitor.auditsUsed,
          uptimeChecksUsed: visitor.uptimeChecksUsed,
        }
      : null,
  };
}

/** Outside the demo anyone with access can run checks; in it, only on your own site. */
export function canRunChecks(view: DemoView, siteId: string): boolean {
  return !view.demo || view.visitor?.siteId === siteId;
}
