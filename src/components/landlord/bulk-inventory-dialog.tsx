"use client";

import * as React from "react";
import { Loader2, Layers3, Plus, Trash2, WandSparkles, CheckCircle2 } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { toast } from "sonner";

type FloorDraft = { label: string; level: number; roomCount: number; prefix: string; start: number };
const UNIT_TYPES = [
  ["single_room", "Single room"], ["self_contain", "Self contain"], ["shared_room", "Shared room"],
  ["bed_space", "Bed space"], ["apartment", "Apartment"], ["studio", "Studio"],
] as const;

function floorLabel(level: number) {
  if (level === 0) return "Ground floor";
  if (level < 0) return `Basement ${Math.abs(level)}`;
  return `${level}${level % 10 === 1 && level % 100 !== 11 ? "st" : level % 10 === 2 && level % 100 !== 12 ? "nd" : level % 10 === 3 && level % 100 !== 13 ? "rd" : "th"} floor`;
}

export function BulkInventoryDialog({ propertyId, open, onOpenChange, onCreated }: {
  propertyId: string; open: boolean; onOpenChange: (open: boolean) => void; onCreated: () => void;
}) {
  const [floors, setFloors] = React.useState<FloorDraft[]>([{ label: "Ground floor", level: 0, roomCount: 10, prefix: "G", start: 1 }]);
  const [unitType, setUnitType] = React.useState<(typeof UNIT_TYPES)[number][0]>("single_room");
  const [capacity, setCapacity] = React.useState("1");
  const [rent, setRent] = React.useState("");
  const [caution, setCaution] = React.useState("0");
  const [legal, setLegal] = React.useState("0");
  const [availableFrom, setAvailableFrom] = React.useState("");
  const [submitting, setSubmitting] = React.useState(false);
  const totalRooms = floors.reduce((sum, floor) => sum + floor.roomCount, 0);

  function updateFloor(index: number, patch: Partial<FloorDraft>) {
    setFloors(current => current.map((floor, i) => i === index ? { ...floor, ...patch } : floor));
  }
  function addFloor() {
    const nextLevel = Math.max(0, ...floors.map(floor => floor.level)) + 1;
    setFloors(current => [...current, { label: floorLabel(nextLevel), level: nextLevel, roomCount: 10, prefix: `F${nextLevel}`, start: 1 }]);
  }

  async function submit() {
    const moneyToKobo = (value: string) => {
      const amount = Number(value || 0);
      if (!Number.isFinite(amount) || amount < 0 || !Number.isSafeInteger(Math.round(amount * 100))) return null;
      return Math.round(amount * 100);
    };
    const rentKobo = moneyToKobo(rent);
    const cautionKobo = moneyToKobo(caution);
    const legalKobo = moneyToKobo(legal);
    if (rentKobo == null || rentKobo <= 0) {
      toast.error("Enter a valid annual rent greater than ₦0."); return;
    }
    if (cautionKobo == null || legalKobo == null) {
      toast.error("Caution and legal fees must be valid amounts of ₦0 or more."); return;
    }
    if (!Number.isInteger(Number(capacity)) || Number(capacity) < 1 || Number(capacity) > 20) {
      toast.error("Room capacity must be a whole number between 1 and 20."); return;
    }
    if (floors.length > 20 || totalRooms < 1 || totalRooms > 500) {
      toast.error("A bulk upload supports up to 20 floors and 500 rooms."); return;
    }
    if (floors.some(floor => !floor.label.trim() || floor.label.trim().length > 80 ||
      floor.roomCount < 1 || floor.roomCount > 100 || !Number.isInteger(floor.roomCount) ||
      !Number.isInteger(floor.level) || floor.level < -10 || floor.level > 100 ||
      !Number.isInteger(floor.start) || floor.start < 0 || floor.prefix.trim().length > 180)) {
      toast.error("Check each floor name, level, room count, prefix and starting number."); return;
    }
    if (new Set(floors.map(floor => floor.level)).size !== floors.length) {
      toast.error("Each floor must have a different level number."); return;
    }
    const payload = {
      floors: floors.map((floor, floorIndex) => ({
        label: floor.label.trim(), level: floor.level, position: floorIndex,
        units: Array.from({ length: floor.roomCount }, (_, index) => ({
          name: `${floor.prefix.trim() || "Room"}-${String(floor.start + index).padStart(3, "0")}`,
          unit_type: unitType, capacity: Number(capacity), rent_kobo: rentKobo,
          caution_fee_kobo: cautionKobo, legal_fee_kobo: legalKobo,
          available_from: availableFrom || null,
        })),
      })),
    };
    const names = payload.floors.flatMap(floor => floor.units.map(unit => unit.name.toLowerCase()));
    if (payload.floors.some(floor => floor.units.some(unit => unit.name.length > 200))) {
      toast.error("A generated room name is too long. Shorten the prefix or starting number."); return;
    }
    if (new Set(names).size !== names.length) {
      toast.error("Room names overlap. Change the floor prefixes or starting numbers."); return;
    }
    setSubmitting(true);
    try {
      const response = await fetch(`/api/v1/landlord/properties/${propertyId}/units/bulk`, {
        method: "POST", credentials: "include", headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify(payload),
      });
      const json = await response.json().catch(() => null) as { data?: { floors_created?: number; rooms_created?: number }; error?: { message?: string } } | null;
      if (!response.ok) {
        toast.error("Rooms were not created", { description: json?.error?.message ?? "Review the details and try again." });
        return;
      }
      toast.success(`${json?.data?.rooms_created ?? totalRooms} rooms added`, {
        description: `${json?.data?.floors_created ?? floors.length} floors created. Your property remains subject to its own verification.`,
      });
      onOpenChange(false);
      onCreated();
    } catch {
      toast.error("Could not connect to NetLodge. No partial inventory was saved.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={value => !submitting && onOpenChange(value)}>
      <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><Layers3 className="h-5 w-5" aria-hidden /> Add rooms by floor</DialogTitle>
          <DialogDescription>Set the number of floors and rooms on each floor. NetLodge creates the complete inventory together, or saves nothing if a detail is invalid.</DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border bg-muted/30 p-3">
            <div><p className="text-sm font-medium">Inventory preview</p><p className="text-xs text-muted-foreground">Room names are generated from each floor prefix.</p></div>
            <Badge variant="secondary">{floors.length} floors · {totalRooms} rooms</Badge>
          </div>

          <div className="space-y-3">
            {floors.map((floor, index) => (
              <section key={index} className="space-y-3 rounded-xl border p-3 sm:p-4">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-sm font-semibold">Floor {index + 1}</p>
                  {floors.length > 1 && <Button type="button" size="icon" variant="ghost" aria-label={`Remove ${floor.label}`} onClick={() => setFloors(current => current.filter((_, i) => i !== index))}><Trash2 className="h-4 w-4" /></Button>}
                </div>
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  <div className="col-span-2 space-y-1"><Label>Floor name</Label><Input value={floor.label} onChange={e => updateFloor(index, { label: e.target.value })} maxLength={80} /></div>
                  <div className="space-y-1"><Label>Level</Label><Input type="number" min={-10} max={100} value={floor.level} onChange={e => updateFloor(index, { level: Number(e.target.value) })} /></div>
                  <div className="space-y-1"><Label>Room count</Label><Input type="number" min={1} max={100} value={floor.roomCount} onChange={e => updateFloor(index, { roomCount: Math.max(0, Math.min(100, Number(e.target.value))) })} /></div>
                  <div className="space-y-1"><Label>Room prefix</Label><Input value={floor.prefix} onChange={e => updateFloor(index, { prefix: e.target.value })} placeholder="e.g. G" /></div>
                  <div className="space-y-1"><Label>Start number</Label><Input type="number" min={0} value={floor.start} onChange={e => updateFloor(index, { start: Math.max(0, Number(e.target.value)) })} /></div>
                </div>
                <p className="text-xs text-muted-foreground">Example: {floor.prefix || "Room"}-{String(floor.start).padStart(3, "0")} to {floor.prefix || "Room"}-{String(floor.start + Math.max(0, floor.roomCount - 1)).padStart(3, "0")}</p>
              </section>
            ))}
            <Button type="button" variant="outline" className="w-full" onClick={addFloor} disabled={floors.length >= 20}><Plus className="mr-2 h-4 w-4" /> Add another floor</Button>
          </div>

          <section className="space-y-3 rounded-xl border p-3 sm:p-4">
            <div><p className="text-sm font-semibold">Default room details</p><p className="text-xs text-muted-foreground">These defaults apply to every generated room. You can edit rooms individually afterwards.</p></div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1"><Label>Room type</Label><Select value={unitType} onValueChange={value => setUnitType(value as typeof unitType)}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent>{UNIT_TYPES.map(([value,label]) => <SelectItem key={value} value={value}>{label}</SelectItem>)}</SelectContent></Select></div>
              <div className="space-y-1"><Label>Capacity</Label><Input type="number" min={1} max={20} value={capacity} onChange={e => setCapacity(e.target.value)} /></div>
              <div className="space-y-1"><Label>Annual rent (₦)</Label><Input type="number" min={1} step="0.01" value={rent} onChange={e => setRent(e.target.value)} placeholder="e.g. 250,000" /></div>
              <div className="space-y-1"><Label>Availability date</Label><Input type="date" value={availableFrom} onChange={e => setAvailableFrom(e.target.value)} /></div>
              <div className="space-y-1"><Label>Caution fee (₦)</Label><Input type="number" min={0} step="0.01" value={caution} onChange={e => setCaution(e.target.value)} /></div>
              <div className="space-y-1"><Label>Legal fee (₦)</Label><Input type="number" min={0} step="0.01" value={legal} onChange={e => setLegal(e.target.value)} /></div>
            </div>
          </section>
          <div className="flex items-start gap-2 rounded-lg bg-muted/40 p-3 text-xs text-muted-foreground"><CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" /> Rooms are created as inventory only. This does not publish or verify the property; each property must pass its own verification.</div>
        </div>

        <DialogFooter className="sticky bottom-0 bg-background pt-3">
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={submitting}>Cancel</Button>
          <Button onClick={submit} disabled={submitting || totalRooms < 1 || totalRooms > 500 || floors.some(f => !f.label.trim() || f.roomCount < 1 || f.roomCount > 100 || f.level < -10 || f.level > 100) || new Set(floors.map(f => f.level)).size !== floors.length}>
            {submitting ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <WandSparkles className="mr-2 h-4 w-4" />} Generate {totalRooms} rooms
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
