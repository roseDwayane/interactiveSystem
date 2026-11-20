import { FC, useEffect, useRef } from "react";
import { useServerText } from "../../hooks/useServerText";

type TextDisplayProps = {
  containerRef: React.RefObject<HTMLDivElement>;
};

export const TextDisplay:FC<TextDisplayProps> = ({
  containerRef,
}) => {
  const { text } = useServerText();
  const currentIndex = text.length - 1;
  const prevScrollTop = useRef(0);

  useEffect(() => {
    if (containerRef.current) {
      prevScrollTop.current = containerRef.current.scrollTop;
      containerRef.current.scroll({
        top: containerRef.current.scrollHeight,
        behavior: "smooth",
      });
    }
  }, [text]);

  if (text.length === 0) {
    return <span className="empty">（模型說的話會逐字出現在這裡）</span>;
  }
  return (
    <>
      {text.map((t, i) => (
        <span
          key={i}
          className={`${i === currentIndex ? "font-bold" : "font-normal"}`}
        >
          {t}
        </span>
      ))}
    </>
  );
};
