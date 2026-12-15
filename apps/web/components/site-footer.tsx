import { SiteFooter as EnigmicFooter } from "@enigmic-co/ui/SiteFooter";

export function SiteFooter() {
  return (
    <EnigmicFooter>
      <p>
        <strong className="font-medium text-foreground">Enigmic Monitor</strong>{" "}
        watches uptime, audits, performance and security advisories for the
        sites it is given.
      </p>
    </EnigmicFooter>
  );
}
