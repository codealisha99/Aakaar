/**
 * Button label that rolls to a duplicate of itself on hover (inside a `button()` from ../ui).
 * The duplicate is CSS generated content with empty alt text, so screen readers skip it.
 */
export function RollLabel({ text }: { text: string }) {
  return (
    <span
      className="relative inline-block overflow-hidden leading-[1.25] after:absolute after:inset-x-0 after:top-full after:block after:transition-transform after:duration-[450ms] after:ease-out after:content-[attr(data-text)_/_''] group-hover/btn:after:-translate-y-full"
      data-text={text}
    >
      <span className="block transition-transform duration-[450ms] ease-out group-hover/btn:-translate-y-full">{text}</span>
    </span>
  );
}
