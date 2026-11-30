"use client";

import { useId, useState, type ChangeEvent, type FormEvent, type ReactNode } from "react";
import Link from "next/link";
import { Check, ChevronDown, ImagePlus, Plus, X } from "lucide-react";
import { useWorkspace } from "@/components/workspace-provider";
import { maxMenuOptions, type Food } from "@/data/workspace";
import { Button } from "@/components/ui/button";
import styles from "./new-food.module.css";

const priceInput = { type: "number", inputMode: "decimal", min: "0.01", max: "999999.99", step: "0.01" } as const;

export function FoodForm({ food, onSave, cancel }: {
  food?: Food; onSave: (food: Food) => Promise<void>; cancel: ReactNode;
}) {
  const { categories, allows, owner, business } = useWorkspace();
  const categoryLabel = useId();
  const tracksStock = food?.quantity != null;
  const [categoryId, setCategoryId] = useState(food?.categoryId ?? 0);
  const [basePrice, setBasePrice] = useState(food && !food.options?.length ? String(food.price) : "");
  const [categoryPrices, setCategoryPrices] = useState(() =>
    Object.fromEntries((food?.options ?? []).filter((option) => !option.name).map(({ id, price }) => [id, String(price)])),
  );
  const [customOptions, setCustomOptions] = useState(() =>
    (food?.options ?? []).flatMap(({ id, name, price }) => name ? [{ id, name, price: String(price) }] : []),
  );
  const categoryOptions = categories.find(({ id }) => id === categoryId)?.options ?? [];
  const pricedCategoryOptions = categoryOptions.filter(({ id }) => categoryPrices[id]?.trim());
  const optionCount = pricedCategoryOptions.length + customOptions.length;
  const [image, setImage] = useState(food?.image);
  const [imageName, setImageName] = useState("");
  const [saving, setSaving] = useState(false);
  const [reading, setReading] = useState(false);
  const [imageError, setImageError] = useState("");
  const [error, setError] = useState("");

  function selectImage(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    setImageError("");
    if (!["image/png", "image/jpeg", "image/webp"].includes(file.type) || file.size > 2 * 1024 * 1024) {
      setImageError("Choose a PNG, JPG, or WEBP image up to 2 MB.");
      event.target.value = "";
      return;
    }
    const reader = new FileReader();
    setReading(true);
    reader.onload = () => {
      setImage(String(reader.result));
      setImageName(file.name);
    };
    reader.onerror = () => setImageError("Could not open that image. Choose another file.");
    reader.onloadend = () => setReading(false);
    reader.readAsDataURL(file);
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (reading || saving) return;
    const data = new FormData(event.currentTarget);
    const name = String(data.get("name") ?? "").trim();
    const options = [
      ...pricedCategoryOptions.map(({ id }) => ({ id, price: Number(categoryPrices[id]) })),
      ...customOptions.map(({ id, name, price }) => ({ id, name: name.trim(), price: Number(price) })),
    ];
    const price = options.length ? Math.min(...options.map((option) => option.price)) : Number(basePrice);
    const quantity = tracksStock ? Number(data.get("quantity")) : null;
    if (!name || !categories.some(({ id }) => id === categoryId) || !Number.isFinite(price) || price <= 0) {
      setError("Enter a name, category, and valid price.");
      return;
    }
    if (options.length > maxMenuOptions) {
      setError(`Use up to ${maxMenuOptions} options per food.`);
      return;
    }
    const optionNames = [...pricedCategoryOptions.map(({ name }) => name), ...customOptions.map(({ name }) => name.trim())];
    if (optionNames.some((name) => !name)
      || new Set(optionNames.map((name) => name.toLowerCase())).size !== optionNames.length) {
      setError("Give each priced option a different name.");
      return;
    }
    if (quantity !== null && (!Number.isSafeInteger(quantity) || quantity < 0 || quantity > 999999)) {
      setError("Enter a whole-number quantity between 0 and 999,999.");
      return;
    }
    setSaving(true);
    setError("");
    try {
      await onSave({
        id: food?.id ?? 0, name, categoryId, price, options, quantity, version: food?.version,
        image: image?.startsWith("data:") ? image : undefined,
        status: data.get("status") === "Unavailable" ? "Unavailable" : "Available",
        emoji: food?.emoji ?? "🍽️", tone: food?.tone ?? "rice",
      });
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Couldn’t save this food.");
    } finally {
      setSaving(false);
    }
  }

  return <form className={styles.form} onSubmit={save}>
    <div className={styles.fields}>
      <label>Food name<input required name="name" maxLength={80} defaultValue={food?.name} placeholder="Enter food name" /></label>
      <label><span id={categoryLabel}>Category</span><span className={styles.selectWrap}>
        <select required name="category" aria-labelledby={categoryLabel} value={categoryId || ""} onChange={(event) => setCategoryId(Number(event.target.value))}>
          <option value="" disabled>Select category</option>{categories.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}
        </select><ChevronDown aria-hidden="true" />
      </span></label>
      {!categories.length && <p className="text-sm text-[var(--muted)]">Add a category before saving a food. {owner && <Link href="/categories" className="font-semibold underline">Go to categories</Link>}</p>}
      {optionCount === 0 && <label>Price ({business.currency})<span className={styles.priceWrap}><input required name="price" value={basePrice} onChange={(event) => setBasePrice(event.target.value)} {...priceInput} placeholder="Enter price" /></span></label>}
      <fieldset className="grid min-w-0 gap-3 rounded-xl border border-[var(--border)] p-3">
        <legend className="px-1 text-sm font-semibold">Options</legend>
        {categoryOptions.length > 0 && <p className="text-xs text-[var(--muted)]">Enter a price for each category option you sell. Leave the others blank.</p>}
        {categoryOptions.map(({ id, name }) => <label key={id}>
          {name} price ({business.currency})
          <input {...priceInput} value={categoryPrices[id] ?? ""} onChange={(event) => {
            const price = event.target.value;
            setCategoryPrices((current) => ({ ...current, [id]: price }));
          }} />
        </label>)}
        {customOptions.map((option, index) => <div className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-end gap-2" key={option.id}>
          <label className="col-span-full">Option {index + 1} name
            <input required maxLength={40} value={option.name} onChange={(event) => {
              const name = event.target.value;
              setCustomOptions((current) => current.map((row) => row.id === option.id ? { ...row, name } : row));
            }} />
          </label>
          <label>Option {index + 1} price ({business.currency})
            <input required {...priceInput} value={option.price} onChange={(event) => {
              const price = event.target.value;
              setCustomOptions((current) => current.map((row) => row.id === option.id ? { ...row, price } : row));
            }} />
          </label>
          <Button type="button" variant="outline" className="min-h-11 min-w-11" aria-label={`Remove option ${index + 1}`}
            onClick={() => setCustomOptions((current) => current.filter(({ id }) => id !== option.id))}><X aria-hidden="true" /></Button>
        </div>)}
        <Button type="button" variant="outline" className="min-h-11 justify-self-start" disabled={optionCount >= maxMenuOptions} onClick={() => {
          const id = crypto.randomUUID();
          setCustomOptions((current) => [...current, { id, name: "", price: "" }]);
        }}><Plus aria-hidden="true" /> Add food option</Button>
      </fieldset>
      {tracksStock && <label>Quantity<input name="quantity" required type="number" inputMode="numeric" min="0" max="999999" step="1" defaultValue={food?.quantity ?? 0} /></label>}
      <label>Status<span className={styles.selectWrap}><select name="status" defaultValue={food?.status ?? "Available"}><option>Available</option><option>Unavailable</option></select><ChevronDown aria-hidden="true" /></span></label>
    </div>
    {allows("Upload product images") && <div className={styles.imageColumn}>
      <span className={styles.imageLabel}>Food image</span>
      <label className={styles.uploadBox}>
        <input type="file" accept="image/png,image/jpeg,image/webp" onChange={selectImage} disabled={reading} aria-label="Food image" />
        {/* eslint-disable-next-line @next/next/no-img-element -- Local file preview. */}
        {image ? <img src={image} alt="Selected food preview" /> : <span className={styles.uploadIcon}><ImagePlus /></span>}
        <strong>{reading ? "Opening image…" : imageName || (image ? "Replace image" : "Choose image")}</strong>
        <small>PNG, JPG, or WEBP up to 2 MB</small>
      </label>
      {imageError && <p className="text-sm text-rose-800" role="alert">{imageError}</p>}
    </div>
    }
    {error && <p role="alert" className="col-span-full text-sm text-rose-800">{error}</p>}
    <footer className={styles.actions}>{cancel}<button className={styles.saveButton} type="submit" disabled={reading || saving || !categories.length}><Check /> {saving ? "Saving food…" : "Save food"}</button></footer>
  </form>;
}
