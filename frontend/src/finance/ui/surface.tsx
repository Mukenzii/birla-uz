// Presentational primitives shared by the app and the independently localized public landing.
// Keep this entry point independent of the app router, locale bootstrapping and chart runtime.
import type { ComponentPropsWithRef, HTMLAttributes, ReactNode } from "react";

export function Button({
  variant,
  size,
  loading = false,
  disabled,
  className = "",
  children,
  type = "button",
  ...props
}: ComponentPropsWithRef<"button"> & {
  variant?: "primary" | "secondary" | "outline" | "ghost" | "text" | "danger" | "row" | "picker";
  size?: "sm" | "md" | "lg" | "icon";
  loading?: boolean;
}) {
  return (
    <button
      {...props}
      type={type}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      data-variant={variant}
      data-size={size}
      className={`ui-button ${className}`}
    >
      {loading && <span className="ui-spinner" aria-hidden="true" />}
      {children}
    </button>
  );
}
export function Input({
  className = "",
  ...props
}: ComponentPropsWithRef<"input">) {
  return <input {...props} className={`ui-input ${className}`} />;
}
export function Card({
  as: Tag = "section",
  className = "",
  ...props
}: HTMLAttributes<HTMLElement> & { as?: "section" | "div" | "article" }) {
  return <Tag {...props} className={`card ${className}`} />;
}
export function Heading({
  level = 2,
  className = "",
  ...props
}: HTMLAttributes<HTMLHeadingElement> & { level?: 1 | 2 | 3 }) {
  const Tag = `h${level}` as "h1" | "h2" | "h3";
  return <Tag {...props} className={`ui-heading ${className}`} />;
}
export function Text({
  tone = "default",
  size = "body",
  as: Tag = "p",
  className = "",
  ...props
}: HTMLAttributes<HTMLElement> & {
  tone?: "default" | "muted";
  size?: "body" | "label" | "caption";
  as?: "p" | "span";
}) {
  return (
    <Tag
      {...props}
      className={`ui-text ui-text-${size} ui-tone-${tone} ${className}`}
    />
  );
}
export function NumberValue({
  children,
  unit,
  size = "lg",
}: {
  children: ReactNode;
  unit?: string;
  size?: "sm" | "md" | "lg";
}) {
  return (
    <span className={`ui-number ui-number-${size}`}>
      {children}
      {unit && <small>{unit}</small>}
    </span>
  );
}
export function Badge({
  tone = "neutral",
  children,
}: {
  tone?: "neutral" | "success" | "warning" | "danger" | "info";
  children: ReactNode;
}) {
  return (
    <span className={`ui-badge ui-badge-${tone}`}>{children}</span>
  );
}
