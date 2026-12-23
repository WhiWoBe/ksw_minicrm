export function isVerbalCommitment(body: string) {
  const text = body.trim();
  return text === "Mündliche Zusage" || text.startsWith("Mündliche Zusage.");
}

export function verbalCommitmentFromLogs(logs: { body: string; createdAt: string }[]) {
  const first = logs
    .filter((entry) => isVerbalCommitment(entry.body))
    .sort((left, right) => left.createdAt.localeCompare(right.createdAt))[0];
  return {
    verbalCommitment: Boolean(first),
    verbalCommitmentAt: first?.createdAt ?? null,
  };
}
