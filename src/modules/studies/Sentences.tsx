/** Une phrase par paragraphe : justifiées une à une, elles ne laissent pas de grands espaces sur téléphone. */
export function Sentences({ text }: { text: string }) {
  return <div className="grid gap-1">{text.split(/(?<=\.) (?=\p{Lu})/u).map((sentence) => <p key={sentence}>{sentence}</p>)}</div>;
}
