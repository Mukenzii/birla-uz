import { createElement, forwardRef } from "react";
import type { JiggiconComponent, JiggiconHandle, JiggiconProps } from "jiggicons-react";

/** Decorative artwork: interaction and keyboard focus belong to the enclosing control. */
export function filled(Icon: JiggiconComponent): JiggiconComponent {
  const Component = forwardRef<JiggiconHandle, JiggiconProps>(
    ({ variant = "solid", animate = "none", style, ...props }, ref) =>
      createElement(Icon, {
        ...props,
        variant,
        ref,
        animate,
        focusable: false,
        tabIndex: -1,
        style: { ...style, pointerEvents: "none" },
      }),
  );
  Component.displayName = Icon.displayName;
  return Object.assign(Component, { icon: Icon.icon });
}
