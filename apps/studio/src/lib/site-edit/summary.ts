/** Human summary stored as the new version's revision request, e.g. "Edited 3 texts and 2 colours". */
export function summarizeChanges(counts: { texts: number; colours: number }): string {
  const parts: string[] = [];
  if (counts.texts > 0) parts.push(`${counts.texts} ${counts.texts === 1 ? 'text' : 'texts'}`);
  if (counts.colours > 0) parts.push(`${counts.colours} ${counts.colours === 1 ? 'colour' : 'colours'}`);
  return parts.length ? `Edited ${parts.join(' and ')}` : '';
}
