"use client";
import { AnimatePresence, motion } from "framer-motion";
import { Plus, RotateCcw, X } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { DEFAULT_KEYWORDS } from "@/lib/types";

export function KeywordChips({ value, onChange }: { value: string[]; onChange: (v: string[]) => void }) {
  const [draft, setDraft] = useState("");

  function add(raw: string) {
    const parts = raw
      .split(/[,\n]/)
      .map((s) => s.trim().replace(/\s+/g, " "))
      .filter((s) => s.length >= 2);
    if (!parts.length) return;
    const next = [...value];
    for (const p of parts) if (!next.some((k) => k.toLowerCase() === p.toLowerCase())) next.push(p);
    onChange(next.slice(0, 20));
    setDraft("");
  }

  return (
    <div className="space-y-3">
      <ul className="flex flex-wrap gap-2" aria-label="Keywords">
        <AnimatePresence initial={false}>
          {value.map((k) => (
            <motion.li
              key={k}
              layout
              initial={{ opacity: 0, scale: 0.8 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.8 }}
              className="group inline-flex items-center gap-1 rounded-full border bg-muted/60 py-1 pl-3 pr-1 text-sm"
            >
              <span>{k}</span>
              <button
                type="button"
                onClick={() => onChange(value.filter((x) => x !== k))}
                className="grid size-6 place-items-center rounded-full text-muted-foreground transition-colors hover:bg-danger/15 hover:text-danger"
                aria-label={`Remove keyword ${k}`}
              >
                <X className="size-3.5" />
              </button>
            </motion.li>
          ))}
        </AnimatePresence>
      </ul>
      <div className="flex gap-2">
        <Input
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === ",") {
              e.preventDefault();
              add(draft);
            } else if (e.key === "Backspace" && !draft && value.length) {
              onChange(value.slice(0, -1));
            }
          }}
          placeholder="Add keyword and press Enter (e.g. video production agency)"
          aria-label="Add keyword"
        />
        <Button type="button" variant="outline" onClick={() => add(draft)} disabled={!draft.trim()} aria-label="Add keyword">
          <Plus />
        </Button>
        <Button type="button" variant="ghost" onClick={() => onChange(DEFAULT_KEYWORDS)} title="Reset to defaults" aria-label="Reset keywords to defaults">
          <RotateCcw />
        </Button>
      </div>
    </div>
  );
}
