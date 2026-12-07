import { createElement, forwardRef } from "react";
import type { JiggiconComponent, JiggiconHandle, JiggiconProps } from "jiggicons-react";

/** Product-wide default, separate from vendor-generated icon files. */
export function filled(Icon: JiggiconComponent): JiggiconComponent {
  const Component = forwardRef<JiggiconHandle, JiggiconProps>(
    ({ variant = "solid", ...props }, ref) =>
      createElement(Icon, { ...props, variant, ref }),
  );
  Component.displayName = Icon.displayName;
  return Object.assign(Component, { icon: Icon.icon });
}
