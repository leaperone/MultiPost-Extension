/** Map the historical misspelling the Web client still sends. */
export function getRightAction(action: string): string {
  if (action.startsWith('MUTLIPOST')) return action.replace(/^MUTLIPOST/u, 'MULTIPOST');
  return action;
}
