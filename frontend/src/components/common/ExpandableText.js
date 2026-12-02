import { useEffect, useRef, useState } from "react";

function ExpandableText({ text, className = "" }) {
  const textRef = useRef(null);
  const [expanded, setExpanded] = useState(false);
  const [hasOverflow, setHasOverflow] = useState(false);

  useEffect(() => {
    setExpanded(false);
    setHasOverflow(false);
  }, [text]);

  useEffect(() => {
    const node = textRef.current;
    if (!node) return undefined;

    const measureOverflow = () => {
      const originalStyle = node.style.cssText;
      const computedStyle = window.getComputedStyle(node);
      const fontSize = Number.parseFloat(computedStyle.fontSize) || 16;
      const lineHeight =
        Number.parseFloat(computedStyle.lineHeight) || fontSize * 1.2;
      const verticalPadding =
        (Number.parseFloat(computedStyle.paddingTop) || 0) +
        (Number.parseFloat(computedStyle.paddingBottom) || 0);

      node.style.display = "block";
      node.style.webkitLineClamp = "unset";
      node.style.overflow = "visible";
      node.style.maxHeight = "none";
      const fullHeight = Math.max(0, node.scrollHeight - verticalPadding);
      node.style.cssText = originalStyle;

      const overflows = fullHeight > lineHeight * 2 + 1;
      setHasOverflow(overflows);
    };

    measureOverflow();
    window.addEventListener("resize", measureOverflow);

    const observer =
      typeof ResizeObserver === "undefined"
        ? null
        : new ResizeObserver(measureOverflow);
    observer?.observe(node.parentElement || node);

    return () => {
      window.removeEventListener("resize", measureOverflow);
      observer?.disconnect();
    };
  }, [text, expanded]);

  function toggleExpanded(event) {
    event.stopPropagation();
    setExpanded((current) => !current);
  }

  return (
    <div>
      <p
        ref={textRef}
        className={className}
        style={
          expanded
            ? undefined
            : {
                display: "-webkit-box",
                WebkitBoxOrient: "vertical",
                WebkitLineClamp: 2,
                overflow: "hidden",
              }
        }
      >
        {text}
      </p>
      {hasOverflow && (
        <button
          type="button"
          onClick={toggleExpanded}
          aria-expanded={expanded}
          className="mt-1 text-sm font-semibold text-primary hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
        >
          {expanded ? "Read less" : "Read more"}
        </button>
      )}
    </div>
  );
}

export default ExpandableText;
