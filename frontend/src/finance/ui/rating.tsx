import { Star } from "@/icons";

export function Rating({ value }: { value: string | number }) {
  return (
    <span className="ui-rating">
      {value}<Star variant="solid" aria-hidden="true" />
    </span>
  );
}
