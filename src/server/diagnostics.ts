let lastRoute = "";
let recordedSignal = false;

function record(event: string, details: Record<string, unknown>) {
  console.error(JSON.stringify({
    ts: new Date().toISOString(),
    event,
    lastRoute,
    ...details,
  }));
}

export function noteRoute(method: string, path: string) {
  lastRoute = `${method} ${path.split("?")[0]}`;
}

function errorDetails(reason: unknown) {
  const error = reason instanceof Error ? reason : new Error("Unhandled rejection");
  return { name: error.name, message: error.message, stack: error.stack ?? "" };
}

export function installProcessDiagnostics() {
  process.on("uncaughtException", (error) => {
    record("uncaughtException", errorDetails(error));
    process.exit(1);
  });
  process.on("unhandledRejection", (reason) => {
    record("unhandledRejection", errorDetails(reason));
    process.exit(1);
  });
  for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const) {
    process.on(signal, () => {
      if (recordedSignal) return;
      recordedSignal = true;
      record("signal", { signal });
      const code = signal === "SIGINT" ? 130 : signal === "SIGTERM" ? 143 : 129;
      process.exit(code);
    });
  }
  process.on("exit", (code) => {
    record("exit", { code });
  });
}
