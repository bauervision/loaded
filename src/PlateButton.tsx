import { canRemove, type Plate, type PlateMode } from "./calculator";
type Props = {
  plate: Plate;
  count: number;
  mode: PlateMode;
  removing: boolean;
  onTap: () => void;
};
export default function PlateButton({
  plate,
  count,
  mode,
  removing,
  onTap,
}: Props) {
  const needsSingle = removing && mode === "pairs" && count === 1;
  return (
    <button
      className={`plate ${count ? "loaded" : ""}`}
      disabled={removing && !canRemove(count, mode)}
      onClick={onTap}
      aria-label={`${removing ? "Remove" : "Add"} ${mode === "pairs" ? "two" : "one"} ${plate} pound plates. ${count} loaded.${needsSingle ? " Switch to Singles to remove." : ""}`}
    >
      <span className="plate-top">
        <span className="plate-weight">
          {plate}
          <small> LB</small>
        </span>
        <span className="count" aria-label={`${count} physical plates`}>
          ×{count}
        </span>
      </span>
      <span className="plate-bottom">
        <span>
          {needsSingle ? "Use Singles to remove" : `${plate * count} lb loaded`}
        </span>
        <span className="tap-symbol" aria-hidden="true">
          {removing ? "−" : "+"}
        </span>
      </span>
    </button>
  );
}
