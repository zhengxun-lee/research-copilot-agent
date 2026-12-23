import { useLayoutEffect, useRef, type ComponentProps } from "react";
import { mountSelect } from "../../web/lib/select-menu.js";

type Props = ComponentProps<"select"> & { kind: "history" | "export" };

export default function MenuSelect({ kind, ...props }: Props) {
  const ref = useRef<HTMLSelectElement>(null);
  const menu = useRef<ReturnType<typeof mountSelect> | null>(null);
  useLayoutEffect(() => {
    const control = mountSelect(ref.current!, kind);
    menu.current = control;
    return () => control.destroy();
  }, [kind]);
  useLayoutEffect(() => menu.current?.sync());
  return (
    <span className={"rp-select rp-" + kind}>
      <select {...props} ref={ref} />
    </span>
  );
}
