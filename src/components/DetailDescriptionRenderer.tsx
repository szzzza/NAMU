import React from "react";
import Markdown from "react-markdown";
import remarkBreaks from "remark-breaks";
import remarkGfm from "remark-gfm";
import { cn } from "../lib/utils";

interface DetailDescriptionRendererProps {
  content: string;
  compact?: boolean;
  className?: string;
  onImageClick?: (
    src: string,
    event: React.MouseEvent<HTMLImageElement>,
  ) => void;
}

const extractPlainText = (node: React.ReactNode): string => {
  if (node == null || typeof node === "boolean") return "";
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(extractPlainText).join("");
  if (React.isValidElement<{ children?: React.ReactNode }>(node)) {
    return extractPlainText(node.props.children);
  }
  return "";
};

/**
 * Formats checklist detail descriptions and visa descriptions with:
 * - Korean word-level line wrapping (word-break: keep-all + overflow-wrap: break-word)
 * - Clean paragraph separation, bulleted/numbered lists, and manual line breaks
 * - Visual distinction for **■ ...** section headings and **■ 출처** source blocks
 * - Preserved Markdown, GFM, links, images, and dark mode compatibility
 */
export default function DetailDescriptionRenderer({
  content,
  compact = false,
  className,
  onImageClick,
}: DetailDescriptionRendererProps) {
  if (!content || !content.trim()) return null;

  return (
    <div
      className={cn(
        "namu-description-content prose dark:prose-invert max-w-none",
        compact
          ? "namu-description-compact prose-sm text-[11.5px] leading-relaxed"
          : "prose-sm sm:prose-base text-neutral-700 dark:text-neutral-200 leading-relaxed",
        "prose-img:rounded-xl prose-img:border prose-img:border-neutral-200 dark:prose-img:border-neutral-800",
        className,
      )}
    >
      <Markdown
        remarkPlugins={[[remarkGfm, { singleTilde: false }], remarkBreaks]}
        components={{
          p: ({ node, children, ...props }) => {
            const plain = extractPlainText(children).trim();
            const isSourceBlock =
              /^■\s*출처\b/.test(plain) ||
              /^\[출처\]/.test(plain) ||
              /^출처\s*[:：]/.test(plain);

            if (isSourceBlock) {
              return (
                <div
                  className={cn(
                    "namu-desc-source mt-4 pt-3 border-t border-neutral-200/80 dark:border-neutral-800 text-neutral-500 dark:text-neutral-400",
                    compact ? "text-[11px] mt-2.5 pt-2" : "text-xs sm:text-[13px]",
                  )}
                >
                  <p {...props} className="!mb-0">
                    {children}
                  </p>
                </div>
              );
            }

            const isSubheadingLine = /^■\s+/.test(plain);
            if (isSubheadingLine) {
              return (
                <p
                  {...props}
                  className={cn(
                    "namu-desc-section-block",
                    compact ? "mt-2.5 first:mt-0" : "mt-4 first:mt-0",
                  )}
                >
                  {children}
                </p>
              );
            }

            return <p {...props}>{children}</p>;
          },
          strong: ({ node, children, ...props }) => {
            const plain = extractPlainText(children).trim();
            const isSectionHeading = /^■\s+/.test(plain);
            const isSourceHeading = /^■\s*출처\b/.test(plain);

            if (isSourceHeading) {
              return (
                <strong
                  {...props}
                  className="font-bold text-neutral-600 dark:text-neutral-300"
                >
                  {children}
                </strong>
              );
            }

            if (isSectionHeading) {
              return (
                <strong
                  {...props}
                  className={cn(
                    "font-bold tracking-tight",
                    compact
                      ? "text-current"
                      : "text-neutral-900 dark:text-white text-[0.95em]",
                  )}
                >
                  {children}
                </strong>
              );
            }

            return (
              <strong
                {...props}
                className={cn(
                  "font-semibold",
                  compact
                    ? "text-current"
                    : "text-neutral-900 dark:text-neutral-50",
                )}
              >
                {children}
              </strong>
            );
          },
          ul: ({ node, ...props }) => (
            <ul {...props} className="list-disc pl-5 space-y-1" />
          ),
          ol: ({ node, ...props }) => (
            <ol {...props} className="list-decimal pl-5 space-y-1" />
          ),
          li: ({ node, ...props }) => <li {...props} className="pl-0.5" />,
          img: ({ node, ...props }) =>
            props.src ? (
              <img
                {...props}
                src={props.src}
                referrerPolicy="no-referrer"
                onClick={
                  onImageClick
                    ? (e) => onImageClick(props.src as string, e)
                    : undefined
                }
                className={cn(
                  "rounded-xl border border-neutral-200 dark:border-neutral-800 max-w-full h-auto",
                  onImageClick &&
                    "cursor-pointer hover:opacity-90 transition-opacity",
                )}
              />
            ) : null,
          a: ({ node, ...props }) => (
            <a
              {...props}
              target="_blank"
              rel="noopener noreferrer"
              className="text-blue-600 dark:text-blue-400 font-semibold underline decoration-blue-300/80 dark:decoration-blue-700/80 underline-offset-2 hover:text-blue-800 dark:hover:text-blue-300 transition-colors break-words"
            />
          ),
        }}
      >
        {content}
      </Markdown>
    </div>
  );
}
