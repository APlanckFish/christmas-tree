import { useEffect, useRef } from "react";
import { createScene, type TreeControls } from "./tree/scene";

interface ChristmasTreeProps extends TreeControls {
  onReady?: () => void;
}

export default function ChristmasTree({ onReady, ...props }: ChristmasTreeProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const controls = useRef<TreeControls>(props);
  const onReadyRef = useRef(onReady);

  useEffect(() => {
    controls.current = props;
  }, [props.mode, props.handPosition, props.handDetected]);

  useEffect(() => {
    onReadyRef.current = onReady;
  }, [onReady]);

  useEffect(() => {
    const container = containerRef.current!;
    let dispose: (() => void) | undefined;
    const frame = requestAnimationFrame(() => {
      dispose = createScene(container, controls, () => onReadyRef.current?.());
    });
    return () => {
      cancelAnimationFrame(frame);
      dispose?.();
    };
  }, []);

  return <div ref={containerRef} className="christmas-tree-container" />;
}
