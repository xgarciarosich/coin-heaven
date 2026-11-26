import { useEffect, useState } from "react";
import { Sparkles, X } from "lucide-react";
import { Button } from "@/components/ui/controls";
import { useLang, useT } from "@/lib/i18n";
import { RELEASES, newer } from "./notes";

const SEEN = "coinheaven.seenVersion";

/**
 * Once after an update: what changed since the version last opened. A first
 * install has nothing to compare with, so it only remembers the version.
 */
export function WhatsNew({ version }: { version: string | null }) {
  const t = useT();
  const lang = useLang();
  const [since, setSince] = useState<string | null>(null);

  useEffect(() => {
    if (!version) return;
    try {
      const seen = localStorage.getItem(SEEN);
      const anything = seen && RELEASES.some((r) => newer(r.version, seen) && !newer(r.version, version));
      if (seen && newer(version, seen) && anything) setSince(seen);
      else localStorage.setItem(SEEN, version);
    } catch {
      /* nowhere to remember it: say nothing rather than every time */
    }
  }, [version]);

  if (!version || !since) return null;
  const shown = RELEASES.filter((r) => newer(r.version, since) && !newer(r.version, version));
  const close = () => {
    try {
      localStorage.setItem(SEEN, version);
    } catch {
      /* ignore */
    }
    setSince(null);
  };

  return (
    <div className="fixed inset-0 z-50 grid place-items-center p-6">
      <button type="button" aria-label={t.common.close} onClick={close} className="absolute inset-0 bg-[oklch(0_0_0/0.25)]" />
      <div role="dialog" aria-label={t.common.whatsNew} className="relative max-h-[80vh] w-[32rem] max-w-full overflow-y-auto rounded-[14px] border border-rule bg-surface p-6 shadow-[0_24px_64px_oklch(0_0_0/0.2)]">
        <div className="mb-4 flex items-center gap-3">
          <span className="grid size-8 place-items-center rounded-full bg-brass-wash text-brass">
            <Sparkles className="size-4" strokeWidth={1.75} />
          </span>
          <p className="flex-1 text-[16px] text-ink">{t.common.whatsNew}</p>
          <Button variant="ghost" onClick={close} aria-label={t.common.close}>
            <X className="size-4" strokeWidth={2} />
          </Button>
        </div>
        <div className="space-y-5">
          {shown.map((r) => (
            <section key={r.version}>
              <p className="eyebrow mb-1.5">{r.version}</p>
              <ul className="list-disc space-y-1.5 pl-5 text-[12.5px] leading-[1.55] text-ink-2">
                {(lang === "es" ? r.es : r.en).map((line) => (
                  <li key={line}>{line}</li>
                ))}
              </ul>
            </section>
          ))}
        </div>
        <div className="mt-6 flex justify-end">
          <Button variant="primary" onClick={close}>
            {t.common.gotIt}
          </Button>
        </div>
      </div>
    </div>
  );
}
