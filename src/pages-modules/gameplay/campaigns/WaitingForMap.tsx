/** Why a launch is off while the map is made; its button names `id`. */
export function WaitingForMap({
  id,
}: {
  readonly id: string;
}): React.ReactElement {
  return (
    <p
      role="status"
      id={id}
      data-testid={id}
      className="text-text-theme-secondary mt-2 text-sm"
    >
      Waiting for the map
    </p>
  );
}
