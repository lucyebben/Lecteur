// Placeholder for buttons whose real behavior arrives in a later milestone.
// Using one helper everywhere makes these easy to find later: search for "comingSoon(".
export function comingSoon(feature: string, milestone: number): void {
  window.alert(`${feature} arrives in milestone ${milestone}.`);
}
