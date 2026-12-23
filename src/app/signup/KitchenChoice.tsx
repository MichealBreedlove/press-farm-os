import Link from "next/link";

type Props = {
  restaurants: ReadonlyArray<{ id: string; name: string }>;
  restaurantId: string;
  confirmed: boolean;
  onKitchen: (id: string) => void;
  onConfirm: (value: boolean) => void;
  sample?: boolean;
};

export function KitchenChoice({ restaurants, restaurantId, confirmed, onKitchen, onConfirm, sample }: Props) {
  const kitchen = restaurants.find(r => r.id === restaurantId);
  return (
    <div>
      <label htmlFor="restaurant" className="login-label">Restaurant</label>
      {restaurants.length === 0 ? (
        <p className="text-sm text-red-700 bg-red-50/70 rounded-lg px-4 py-3 border border-red-100/80">
          No restaurants available yet. Contact Press Farm.
        </p>
      ) : (
        <select
          id="restaurant"
          required
          aria-label="Select your restaurant"
          value={restaurantId}
          onChange={(e) => {
            onKitchen(e.target.value);
          }}
          className="login-input"
        >
          <option value="" disabled>Choose your kitchen</option>
          {restaurants.map((r) => (
            <option key={r.id} value={r.id}>
              {r.name}
            </option>
          ))}
        </select>
      )}
      {kitchen && (
        <label className="mt-2 flex min-h-12 items-center gap-3 rounded-lg border border-farm-green/30 p-3 text-sm font-medium text-farm-dark">
          <input type="checkbox" required checked={confirmed} className="h-5 w-5 shrink-0 accent-farm-green" onChange={e => onConfirm(e.target.checked)} />
          I will order for {kitchen.name}
        </label>
      )}
      {!sample && <p className="mt-2 text-xs text-farm-muted">Missing your kitchen? <Link href="/about#contact" className="underline">Contact Press Farm</Link> before continuing.</p>}
    </div>
  );
}
