import { useRef } from "react";

export function CardSourceLaunch({
  disabled,
  onFile,
}: {
  disabled: boolean;
  onFile: (file: File | undefined) => void;
}) {
  const cameraRef = useRef<HTMLInputElement>(null);
  const libraryRef = useRef<HTMLInputElement>(null);
  function choose(input: HTMLInputElement) {
    const file = input.files?.[0];
    input.value = "";
    onFile(file);
  }
  return (
    <div className="card-sources">
      <p className="help on-paper">Fotos aus der Mediathek enthalten möglicherweise GPS-Aufnahmedaten.</p>
      <input
        ref={cameraRef}
        className="sr"
        type="file"
        accept="image/*"
        capture="environment"
        disabled={disabled}
        aria-label="Foto aufnehmen"
        onChange={(event) => choose(event.currentTarget)}
      />
      <input
        ref={libraryRef}
        className="sr"
        type="file"
        accept="image/*"
        disabled={disabled}
        aria-label="Aus Mediathek wählen"
        onChange={(event) => choose(event.currentTarget)}
      />
      <div className="actions">
        <button type="button" className="secondary card-source" disabled={disabled} onClick={() => cameraRef.current?.click()}>Foto aufnehmen</button>
        <button type="button" className="secondary card-source" disabled={disabled} onClick={() => libraryRef.current?.click()}>Aus Mediathek wählen</button>
      </div>
    </div>
  );
}
