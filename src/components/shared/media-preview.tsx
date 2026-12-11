"use client";

import * as React from "react";
import { Expand, FileText, Image as ImageIcon, Loader2, X } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";

type MediaPreviewProps = {
  src: string;
  title: string;
  kind?: "image" | "document" | "auto";
  className?: string;
};

/** Compact in-page preview which opens an accessible full-screen viewer. */
export function MediaPreview({ src, title, kind = "auto", className = "" }: MediaPreviewProps) {
  const [open, setOpen] = React.useState(false);
  const [failed, setFailed] = React.useState(false);
  const isImage = kind === "image" || (kind === "auto" && /\.(png|jpe?g|gif|webp|avif|svg)(\?|#|$)/i.test(src));
  const isPdf = !isImage && (kind === "document" || /\.pdf(\?|#|$)/i.test(src));

  React.useEffect(() => { setFailed(false); }, [src]);

  return (
    <>
      <button type="button" onClick={() => setOpen(true)} aria-label={`Expand preview: ${title}`}
        className={`group relative flex w-full items-center gap-3 overflow-hidden rounded-xl border bg-muted/30 p-2 text-left transition-colors hover:bg-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${className}`}>
        <span className="relative flex h-24 w-28 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-muted">
          {isImage && !failed ? <img src={src} alt={title} className="h-full w-full object-cover" onError={() => setFailed(true)} /> :
            isPdf ? <iframe title={`${title} preview`} src={`${src}#toolbar=0&navpanes=0&view=FitH`} className="pointer-events-none h-36 w-32 origin-top scale-75 border-0" /> :
            <span className="flex flex-col items-center gap-1 text-muted-foreground">{isImage ? <ImageIcon className="h-7 w-7" /> : <FileText className="h-7 w-7" />}<span className="text-[10px]">Preview</span></span>}
          <span className="absolute bottom-1 right-1 rounded-md bg-background/90 p-1 opacity-0 shadow transition-opacity group-hover:opacity-100"><Expand className="h-3.5 w-3.5" /></span>
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-medium">{title}</span>
          <span className="mt-1 block text-xs text-muted-foreground">Select to view full screen</span>
        </span>
        <Expand className="mr-2 h-4 w-4 shrink-0 text-muted-foreground" />
      </button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent showCloseButton={false} className="h-[96dvh] w-[calc(100vw-1rem)] max-w-[calc(100vw-1rem)] gap-0 overflow-hidden border-0 bg-background p-0 sm:h-[94dvh] sm:w-[94vw] sm:max-w-[94vw]">
          <div className="flex h-14 shrink-0 items-center justify-between border-b px-4">
            <div className="min-w-0"><DialogTitle className="truncate text-sm">{title}</DialogTitle><DialogDescription className="sr-only">Full-screen media preview</DialogDescription></div>
            <Button type="button" variant="ghost" size="icon" onClick={() => setOpen(false)} aria-label="Close preview"><X className="h-5 w-5" /></Button>
          </div>
          <div className="flex min-h-0 flex-1 items-center justify-center overflow-auto bg-black/95 p-2 sm:p-4">
            {isImage ? <img src={src} alt={title} className="max-h-full max-w-full object-contain" onError={() => setFailed(true)} /> :
              isPdf ? <iframe title={title} src={src} className="h-full w-full rounded-md bg-white" /> :
              <div className="text-center text-sm text-white"><FileText className="mx-auto mb-3 h-10 w-10" />This file type cannot be previewed here.<a href={src} target="_blank" rel="noreferrer" className="mt-3 block underline">Open document in a new tab</a></div>}
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
