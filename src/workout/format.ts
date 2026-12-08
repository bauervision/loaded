export const formatWeight = (lb: number | null | undefined) =>
  lb === null || lb === undefined ? "—" : `${lb} lb`;

export const formatDate = (ms: number) =>
  new Date(ms).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
  });
