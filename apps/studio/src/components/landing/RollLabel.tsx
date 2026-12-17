/** Button label that rolls to a duplicate of itself on hover. The duplicate is hidden from screen readers in CSS. */
export function RollLabel({ text }: { text: string }) {
  return (
    <span className="lp-roll" data-text={text}>
      <span>{text}</span>
    </span>
  );
}
