import { useMemo, useState } from "react";
import {
  DndContext,
  KeyboardSensor,
  MouseSensor,
  TouchSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import { SortableContext, rectSortingStrategy, sortableKeyboardCoordinates, useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { ArrowDown, ArrowUp, Check, GripVertical, Move } from "lucide-react";
import { toast } from "sonner";

import { useStore } from "@/store/useStore";
import { TRAYS_PER_CASE, fmtCases, fmtPeso, fmtQty } from "@/lib/money";
import { sellsByTray } from "@/lib/tray";
import { ToneBadge } from "@/components/shared/status-badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import {
  OTHER_GROUP,
  SORT_LABELS,
  groupNames,
  groupProducts,
  moveGroup,
  moveProduct,
  sortProducts,
} from "@/lib/product-sort";
import type { Product, ProductSort } from "@/lib/types";
import { cn } from "@/lib/utils";

const QUICK = [0.5, 1, 5, 10];
const NEW_GROUP = "__new__";
const NO_GROUP = "__none__";

export function ProductGrid() {
  const products = useStore((s) => s.products);
  const cartLines = useStore((s) => s.cart.lines);
  const addToCart = useStore((s) => s.addToCart);
  const reserve = useStore((s) => s.settings.reserveOnConfirm);
  const sort = useStore((s) => s.settings.productSort ?? "custom");
  const grouped = useStore((s) => s.settings.groupByVariety ?? false);
  const updateSettings = useStore((s) => s.updateSettings);
  const arrangeProducts = useStore((s) => s.arrangeProducts);

  const [arranging, setArranging] = useState(false);
  const [newGroupFor, setNewGroupFor] = useState<Product | null>(null);
  const [newGroupName, setNewGroupName] = useState("");

  const available = (p: Product) => Math.max(0, reserve ? p.cases - p.reserved : p.cases);
  const effectiveSort: ProductSort = arranging ? "custom" : sort;
  const sorted = useMemo(() => sortProducts(products, effectiveSort, available), [products, effectiveSort, reserve]);
  const sections = useMemo(
    () => (grouped ? groupProducts(products, sorted) : [{ name: "", products: sorted }]),
    [grouped, products, sorted],
  );
  const groups = groupNames(products);

  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 180, tolerance: 8 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const onDragEnd = (e: DragEndEvent) => {
    if (!e.over || e.active.id === e.over.id) return;
    const { order, groups: changed } = moveProduct(products, String(e.active.id), String(e.over.id), grouped);
    arrangeProducts(order, changed);
  };

  const setGroup = (p: Product, value: string) => {
    if (value === NEW_GROUP) {
      setNewGroupFor(p);
      setNewGroupName("");
      return;
    }
    const group = value === NO_GROUP ? undefined : value;
    // Joining a group: place it right after that group's last product so the section stays together.
    const ids = products.map((x) => x.id).filter((id) => id !== p.id);
    const lastInGroup = group ? products.map((x) => x.id).filter((id) => products.find((x) => x.id === id)?.group?.trim() === group && id !== p.id).pop() : undefined;
    const at = lastInGroup ? ids.indexOf(lastInGroup) + 1 : ids.length;
    ids.splice(at, 0, p.id);
    arrangeProducts(ids, { [p.id]: group });
  };

  const saveNewGroup = () => {
    const name = newGroupName.trim();
    if (!newGroupFor) return;
    if (!name || name.toLowerCase() === OTHER_GROUP.toLowerCase()) {
      toast.error("Type a name for the variety group.");
      return;
    }
    arrangeProducts(products.map((x) => x.id), { [newGroupFor.id]: name });
    if (!grouped) updateSettings({ groupByVariety: true });
    toast.success(`${newGroupFor.name} moved to “${name}”`);
    setNewGroupFor(null);
  };

  const startArranging = () => {
    if (sort !== "custom") {
      updateSettings({ productSort: "custom" });
      toast.message("Sorting set to “My order” so your arrangement shows.");
    }
    setArranging(true);
  };

  return (
    <div className="p-3">
      {/* Toolbar */}
      <div className="mb-3 flex flex-wrap items-center gap-2">
        {arranging ? (
          <>
            <p className="min-w-0 flex-1 text-[12px] text-muted-foreground">
              Press and hold a card, then drag it{grouped ? " — drop on another section to move it there" : ""}. Tap Done when finished.
            </p>
            <Button size="sm" onClick={() => setArranging(false)}>
              <Check className="mr-1 size-4" /> Done
            </Button>
          </>
        ) : (
          <>
            <Select value={sort} onValueChange={(v) => updateSettings({ productSort: v as ProductSort })}>
              <SelectTrigger className="h-9 w-auto min-w-[9.5rem] text-xs" aria-label="Sort products">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {(Object.keys(SORT_LABELS) as ProductSort[]).map((k) => (
                  <SelectItem key={k} value={k}>
                    {SORT_LABELS[k]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Label className="flex items-center gap-1.5 text-[12px] font-normal text-muted-foreground">
              <Switch checked={grouped} onCheckedChange={(v) => updateSettings({ groupByVariety: v === true })} />
              Group by variety
            </Label>
            <Button variant="outline" size="sm" className="ml-auto h-9" onClick={startArranging}>
              <Move className="mr-1 size-4" /> Arrange
            </Button>
          </>
        )}
      </div>

      <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
        <div className="space-y-4">
          {sections.map((section, si) => {
            const named = section.name && section.name !== OTHER_GROUP;
            const nextIsOther = sections[si + 1]?.name === OTHER_GROUP;
            return (
              <section key={section.name || "all"} aria-label={section.name || undefined}>
                {grouped ? (
                  <div className="mb-2 flex items-center gap-2 px-0.5">
                    <h2 className="text-xs font-bold uppercase tracking-wide text-muted-foreground">{section.name}</h2>
                    <span className="text-[11px] text-muted-foreground">· {section.products.length}</span>
                    {arranging && named ? (
                      <div className="ml-auto flex gap-1">
                        <Button
                          variant="ghost"
                          size="icon"
                          className="size-7"
                          aria-label={`Move ${section.name} section up`}
                          disabled={si === 0}
                          onClick={() => arrangeProducts(moveGroup(products, section.name, -1))}
                        >
                          <ArrowUp className="size-4" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          className="size-7"
                          aria-label={`Move ${section.name} section down`}
                          disabled={si === sections.length - 1 || nextIsOther}
                          onClick={() => arrangeProducts(moveGroup(products, section.name, 1))}
                        >
                          <ArrowDown className="size-4" />
                        </Button>
                      </div>
                    ) : null}
                  </div>
                ) : null}
                <SortableContext items={section.products.map((p) => p.id)} strategy={rectSortingStrategy}>
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-2">
                    {section.products.map((p) => (
                      <ProductCard
                        key={p.id}
                        product={p}
                        available={available(p)}
                        inCart={cartLines.filter((l) => l.productId === p.id).reduce((s, l) => s + l.qty, 0)}
                        reserve={reserve}
                        arranging={arranging}
                        groups={groups}
                        onAdd={(q) => addToCart(p.id, q)}
                        onGroup={(v) => setGroup(p, v)}
                      />
                    ))}
                  </div>
                </SortableContext>
              </section>
            );
          })}
        </div>
      </DndContext>

      {!arranging ? (
        <div className="mt-3 flex items-center gap-1.5 px-1 text-[11px] text-muted-foreground">
          <ToneBadge tone="secondary">Tip</ToneBadge>
          Click a card to add 1 case · use +½ / +1 / +5 / +10 to jump · tap Arrange to move cards or set varieties.
        </div>
      ) : null}

      <Dialog open={!!newGroupFor} onOpenChange={(v) => !v && setNewGroupFor(null)}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>New variety group</DialogTitle>
            <DialogDescription>{newGroupFor ? `${newGroupFor.name} will be moved into this group.` : ""}</DialogDescription>
          </DialogHeader>
          <div>
            <Label className="text-xs">Group name</Label>
            <Input
              className="mt-1"
              autoFocus
              placeholder="e.g. Chicken eggs, Balut & Maalat, Pugo"
              value={newGroupName}
              onChange={(e) => setNewGroupName(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && saveNewGroup()}
            />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setNewGroupFor(null)}>
              Cancel
            </Button>
            <Button onClick={saveNewGroup}>Create group</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function ProductCard({
  product: p,
  available,
  inCart,
  reserve,
  arranging,
  groups,
  onAdd,
  onGroup,
}: {
  product: Product;
  available: number;
  inCart: number;
  reserve: boolean;
  arranging: boolean;
  groups: string[];
  onAdd: (qty?: number) => void;
  onGroup: (value: string) => void;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: p.id,
    disabled: !arranging,
  });
  const low = available <= p.reorderThreshold;
  const out = available <= 0;
  const style = { transform: CSS.Transform.toString(transform), transition };

  if (arranging) {
    return (
      <div
        ref={setNodeRef}
        style={style}
        className={cn(
          "relative touch-manipulation select-none overflow-hidden rounded-xl border-2 border-dashed border-primary/40 bg-card shadow-card",
          isDragging && "z-10 scale-[1.03] border-primary shadow-pop",
        )}
        {...attributes}
        {...listeners}
        aria-label={`Move ${p.name}`}
      >
        <div className="relative">
          <img src={p.image} alt={p.name} loading="lazy" width={768} height={768} className="h-16 w-full object-cover opacity-80" draggable={false} />
          <span className="absolute left-2 top-2 rounded-md bg-background/90 p-1 shadow">
            <GripVertical className="size-4" />
          </span>
        </div>
        <div className="p-2.5">
          <div className="text-sm font-bold leading-tight">{p.name}</div>
          <div className="text-[11px] text-muted-foreground">{fmtPeso(p.defaultPrice)}</div>
          <div onPointerDown={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()} className="mt-2">
            <Select value={p.group?.trim() || NO_GROUP} onValueChange={onGroup}>
              <SelectTrigger className="h-8 text-[11px]" aria-label={`Variety group of ${p.name}`}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={NO_GROUP}>No group (Other)</SelectItem>
                {groups.map((g) => (
                  <SelectItem key={g} value={g}>
                    {g}
                  </SelectItem>
                ))}
                <SelectItem value={NEW_GROUP}>+ New group…</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      ref={setNodeRef}
      role="button"
      tabIndex={0}
      aria-label={`Add one case of ${p.name}`}
      onClick={() => !out && onAdd()}
      onKeyDown={(e) => {
        if ((e.key === "Enter" || e.key === " ") && !out) {
          e.preventDefault();
          onAdd();
        }
      }}
      className={cn(
        "group cursor-pointer select-none overflow-hidden rounded-xl border bg-card shadow-card transition-all hover:-translate-y-px hover:shadow-pop focus-visible:outline-2 focus-visible:outline-ring",
        inCart > 0 && "border-primary ring-2 ring-primary/25",
        out && "cursor-not-allowed opacity-55",
      )}
    >
      <div className="relative">
        <img src={p.image} alt={p.name} loading="lazy" width={768} height={768} className="h-24 w-full object-cover" />
        {inCart > 0 ? (
          <span className="absolute right-2 top-2 rounded-full bg-primary px-2 py-0.5 text-[11px] font-bold text-primary-foreground shadow">
            {fmtQty(inCart)} in order
          </span>
        ) : null}
        {low && !out ? (
          <span className="absolute left-2 top-2 rounded-full bg-warning px-2 py-0.5 text-[10px] font-bold text-warning-foreground shadow">
            Low stock
          </span>
        ) : null}
        {out ? (
          <span className="absolute left-2 top-2 rounded-full bg-destructive px-2 py-0.5 text-[10px] font-bold text-destructive-foreground shadow">
            Out of stock
          </span>
        ) : null}
      </div>
      <div className="p-3">
        <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5">
          <span className="min-w-0 break-words text-sm font-bold leading-tight">{p.name}</span>
          <span className="shrink-0 text-base font-extrabold tabular-nums text-primary">{fmtPeso(p.defaultPrice)}</span>
        </div>
        <div className="mt-0.5 flex flex-wrap items-center justify-between gap-x-2 text-[11px] text-muted-foreground">
          <span className="min-w-0">{p.size}</span>
          <span className="shrink-0 tabular-nums">
            {fmtCases(available)}
            {reserve && p.reserved > 0 ? ` · ${fmtQty(p.reserved)} res.` : ""}
          </span>
        </div>
        <div className="mt-2 grid grid-cols-4 gap-1" onClick={(e) => e.stopPropagation()}>
          {QUICK.map((q) => (
            <button
              key={q}
              type="button"
              disabled={out}
              aria-label={q === 0.5 ? `Add half a case of ${p.name}` : `Add ${q} case${q === 1 ? "" : "s"} of ${p.name}`}
              onClick={() => onAdd(q)}
              className="rounded-lg border bg-secondary/70 py-2 text-xs font-bold transition hover:bg-accent active:scale-95 disabled:opacity-50 lg:py-1"
            >
              +{fmtQty(q)}
            </button>
          ))}
        </div>
        {sellsByTray(p) ? (
          <button
            type="button"
            disabled={available < 1 / TRAYS_PER_CASE - 1e-9}
            aria-label={`Add one tray of ${p.name}`}
            onClick={(e) => {
              e.stopPropagation();
              onAdd(1 / TRAYS_PER_CASE);
            }}
            className="mt-1 w-full rounded-lg border border-dashed bg-background py-2 text-xs font-bold transition hover:bg-accent active:scale-95 disabled:opacity-50 lg:py-1"
          >
            +1 tray · {fmtPeso(Math.round(p.defaultPrice / TRAYS_PER_CASE))}
          </button>
        ) : null}
      </div>
    </div>
  );
}
