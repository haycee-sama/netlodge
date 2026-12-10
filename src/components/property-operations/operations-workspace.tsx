"use client";

import * as React from "react";
import Image from "next/image";
import { AlertCircle, ClipboardCheck, Loader2, RefreshCw, Send, ListTodo, MessageSquareWarning } from "lucide-react";
import { toast } from "sonner";
import { PageHeader, EmptyState } from "@/components/shared/page-components";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { WorkspaceLoadingScreen } from "@/components/shared/workspace-loading-screen";

type Resource = "inspections" | "complaints" | "team-tasks";
type PropertyOption = { id: string; name: string };
type Operation = {
  id: string; property_id: string; unit_id?: string | null; status: string;
  title?: string; subject?: string; description?: string | null; instructions?: string | null;
  outcome?: string | null; category?: string; priority?: string; scheduled_at?: string;
  due_at?: string | null; created_at: string; assigned_agent_profile_id?: string | null;
  tenant_complaint_updates?: Array<{id:string;visibility:string;message:string;created_at:string}>;
  tenant_complaint_attachments?: Array<{id:string;file_name:string;content_type:string;size_bytes:number;created_at:string;preview_url?:string|null}>;
  inspection_checklist_items?: Array<{id:string;area:string;item:string;condition:string;notes:string|null;created_at:string}>;
  property_team_task_updates?: Array<{id:string;actor_profile_id:string;from_status:string;to_status:string;message:string;created_at:string}>;
};
const transitions: Record<Resource, Record<string, string[]>> = {
  inspections: { scheduled: ["in_progress", "cancelled"], in_progress: ["completed", "cancelled"] },
  complaints: { open: ["acknowledged", "investigating", "rejected"], acknowledged: ["investigating", "resolved", "rejected"], investigating: ["resolved", "rejected"], resolved: ["closed", "investigating"] },
  "team-tasks": { open: ["in_progress", "cancelled"], in_progress: ["blocked", "completed", "cancelled"], blocked: ["in_progress", "cancelled"] },
};

export function PropertyOperationsWorkspace({ role, resource }: { role: "agent" | "landlord"; resource: Resource }) {
  const [items,setItems] = React.useState<Operation[]>([]);
  const [properties,setProperties] = React.useState<PropertyOption[]>([]);
  const [propertyId,setPropertyId] = React.useState("");
  const [title,setTitle] = React.useState("");
  const [description,setDescription] = React.useState("");
  const [inspectionType,setInspectionType] = React.useState("routine");
  const [scheduledAt,setScheduledAt] = React.useState("");
  const [priority,setPriority] = React.useState("normal");
  const [dueAt,setDueAt] = React.useState("");
  const [notes,setNotes] = React.useState<Record<string,string>>({});
  const [statuses,setStatuses] = React.useState<Record<string,string>>({});
  const [visibility,setVisibility] = React.useState<Record<string,"tenant_visible"|"internal">>({});
  const [loading,setLoading] = React.useState(true);
  const [saving,setSaving] = React.useState<string|null>(null);
  const [creating,setCreating] = React.useState(false);
  const [checklistDrafts,setChecklistDrafts] = React.useState<Record<string,{area:string;item:string;condition:string;notes:string}>>({});
  const [checklistSaving,setChecklistSaving] = React.useState<string|null>(null);
  const [error,setError] = React.useState<string|null>(null);
  const [downloadingEvidence,setDownloadingEvidence] = React.useState<string|null>(null);
  const base = "/api/v1/" + role + "/" + resource;
  const titleText = resource === "inspections" ? "Property inspections" : resource === "complaints" ? "Tenant complaints" : "Team tasks";
  const Icon = resource === "inspections" ? ClipboardCheck : resource === "complaints" ? MessageSquareWarning : ListTodo;

  const load = React.useCallback(async () => {
    setLoading(true); setError(null);
    try {
      const response = await fetch(base + "?per_page=50",{credentials:"include",headers:{Accept:"application/json"}});
      const json = await response.json().catch(()=>null) as {data?:Operation[];error?:{message?:string}}|null;
      if(!response.ok) throw new Error(json?.error?.message ?? "Could not load " + titleText.toLowerCase());
      setItems(json?.data ?? []);
      {
        const propResponse = await fetch("/api/v1/" + role + "/properties?per_page=50",{credentials:"include",headers:{Accept:"application/json"}});
        const propJson = await propResponse.json().catch(()=>null) as {data?:Array<{id?:string;property_id?:string;name?:string;property?:{id?:string;name?:string}}>;error?:{message?:string}}|null;
        if (!propResponse.ok) throw new Error(propJson?.error?.message ?? "Could not load your properties");
        const options = (propJson?.data ?? []).map(p=>({id:p.id ?? p.property_id ?? p.property?.id ?? "",name:p.name ?? p.property?.name ?? "Property"})).filter(p=>p.id);
        setProperties(options);
        setPropertyId(current=>current || options[0]?.id || "");
      }
    } catch(cause) { setError(cause instanceof Error ? cause.message : "Could not load operations"); }
    finally { setLoading(false); }
  },[base,role,resource,titleText]);
  React.useEffect(()=>{void load();},[load]);

  async function createRecord(event: React.FormEvent) {
    event.preventDefault();
    if(!propertyId || title.trim().length < 3) { toast.error("Choose a property and enter a title."); return; }
    setCreating(true);
    try {
      const body = resource === "inspections"
        ? {property_id:propertyId,inspection_type:inspectionType,scheduled_at:new Date(scheduledAt).toISOString(),title:title.trim(),instructions:description.trim() || undefined}
        : {property_id:propertyId,title:title.trim(),description:description.trim() || undefined,priority,due_at:dueAt ? new Date(dueAt).toISOString() : undefined};
      const response=await fetch(base,{method:"POST",credentials:"include",headers:{"Content-Type":"application/json",Accept:"application/json"},body:JSON.stringify(body)});
      const json=await response.json().catch(()=>null) as {error?:{message?:string}}|null;
      if(!response.ok) throw new Error(json?.error?.message ?? "Could not create record");
      toast.success(resource === "inspections" ? "Inspection scheduled" : "Team task created");
      setTitle("");setDescription("");setScheduledAt("");setDueAt("");await load();
    } catch(cause) { toast.error(cause instanceof Error ? cause.message : "Could not create record"); }
    finally { setCreating(false); }
  }

  async function addChecklistItem(inspection:Operation) {
    const draft=checklistDrafts[inspection.id] ?? {area:"",item:"",condition:"not_checked",notes:""};
    if(!draft.area.trim() || !draft.item.trim()) {toast.error("Enter the inspection area and checklist item.");return;}
    setChecklistSaving(inspection.id);
    try {
      const response=await fetch(base + "/" + inspection.id + "/checklist",{method:"POST",credentials:"include",headers:{"Content-Type":"application/json",Accept:"application/json"},body:JSON.stringify(draft)});
      const json=await response.json().catch(()=>null) as {error?:{message?:string}}|null;
      if(!response.ok) throw new Error(json?.error?.message??"Could not add checklist item");
      toast.success("Checklist item added");
      setChecklistDrafts(current=>({...current,[inspection.id]:{area:"",item:"",condition:"not_checked",notes:""}}));
      await load();
    } catch(cause) {toast.error(cause instanceof Error?cause.message:"Could not add checklist item");}
    finally {setChecklistSaving(null);}
  }
  function updateChecklistDraft(inspectionId:string, patch:Partial<{area:string;item:string;condition:string;notes:string}>) {
    setChecklistDrafts(current=>{
      const base=current[inspectionId] ?? {area:"",item:"",condition:"not_checked",notes:""};
      return {...current,[inspectionId]:Object.assign({},base,patch)};
    });
  }

  async function openEvidence(complaintId:string,attachmentId:string) {
    setDownloadingEvidence(attachmentId);
    try {
      const response=await fetch(`/api/v1/${role}/complaints/${complaintId}/attachments/${attachmentId}`,{credentials:"include",headers:{Accept:"application/json"}});
      const json=await response.json().catch(()=>null) as {data?:{url:string};error?:{message?:string}}|null;
      if(!response.ok||!json?.data?.url) throw new Error(json?.error?.message??"Could not open complaint evidence");
      window.location.assign(json.data.url);
    } catch(cause) {toast.error(cause instanceof Error?cause.message:"Could not open evidence");}
    finally {setDownloadingEvidence(null);}
  }

  async function transition(item:Operation) {
    const choices=transitions[resource][item.status] ?? [];
    const status=statuses[item.id] && choices.includes(statuses[item.id]) ? statuses[item.id] : choices[0];
    if(!status) return;
    if(resource !== "inspections" && !(notes[item.id] ?? "").trim()) {toast.error("Add a message to the complaint timeline.");return;}
    setSaving(item.id);
    try {
      const body = resource === "inspections" ? {status,outcome:notes[item.id] || undefined}
        : resource === "complaints" ? {status,message:notes[item.id],visibility:visibility[item.id] ?? "tenant_visible"}
        : {status,message:notes[item.id]};
      const response=await fetch(base + "/" + item.id + "/transition",{method:"POST",credentials:"include",headers:{"Content-Type":"application/json",Accept:"application/json"},body:JSON.stringify(body)});
      const json=await response.json().catch(()=>null) as {error?:{message?:string}}|null;
      if(!response.ok) throw new Error(json?.error?.message ?? "Could not update record");
      toast.success("Record updated");setNotes(current=>({...current,[item.id]:""}));await load();
    } catch(cause) {toast.error(cause instanceof Error ? cause.message : "Could not update record");}
    finally {setSaving(null);}
  }

  if(loading) return <WorkspaceLoadingScreen fullPage={false} message={"Loading " + titleText.toLowerCase()} />;
  return <div className="mx-auto max-w-5xl space-y-6">
    <PageHeader eyebrow="Property operations" title={titleText} description={role === "agent" ? "Only records for properties with the required current delegated capability are returned." : "Manage operational records for properties you currently own."} actions={<Button size="sm" variant="outline" onClick={()=>void load()}><RefreshCw className="mr-2 h-4 w-4" aria-hidden/>Refresh</Button>}/>
    {error && <Card><CardContent className="flex flex-col items-start gap-3 p-4 text-sm sm:flex-row sm:items-center"><span className="flex items-center gap-2 text-destructive"><AlertCircle className="h-4 w-4 shrink-0" aria-hidden/>{error}</span><Button size="sm" variant="outline" onClick={()=>void load()}>Try again</Button></CardContent></Card>}
    {resource !== "complaints" && <Card><CardContent className="p-4 sm:p-5">
      <form onSubmit={createRecord} className="space-y-3">
        <h2 className="font-semibold">{resource === "inspections" ? "Schedule an inspection" : "Create a team task"}</h2>
        <label className="block space-y-1 text-sm"><span>Property</span><select required className="h-10 w-full rounded-md border bg-background px-3" value={propertyId} onChange={e=>setPropertyId(e.target.value)}><option value="">Choose property</option>{properties.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
        <label className="block space-y-1 text-sm"><span>Title</span><Input required minLength={3} maxLength={160} value={title} onChange={e=>setTitle(e.target.value)} placeholder={resource === "inspections" ? "e.g. Quarterly safety inspection" : "e.g. Replace corridor lighting"}/></label>
        {resource === "inspections" ? <>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block space-y-1 text-sm"><span>Inspection type</span><select className="h-10 w-full rounded-md border bg-background px-3" value={inspectionType} onChange={e=>setInspectionType(e.target.value)}>{["routine","move_in","move_out","maintenance","safety","other"].map(v=><option key={v} value={v}>{v.replace(/_/g," ")}</option>)}</select></label>
            <label className="block space-y-1 text-sm"><span>Scheduled for</span><Input type="datetime-local" required value={scheduledAt} onChange={e=>setScheduledAt(e.target.value)}/></label>
          </div>
        </> : <>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block space-y-1 text-sm"><span>Priority</span><select className="h-10 w-full rounded-md border bg-background px-3" value={priority} onChange={e=>setPriority(e.target.value)}>{["low","normal","high","urgent"].map(v=><option key={v} value={v}>{v}</option>)}</select></label>
            <label className="block space-y-1 text-sm"><span>Due date (optional)</span><Input type="datetime-local" value={dueAt} onChange={e=>setDueAt(e.target.value)}/></label>
          </div>
        </>}
        <label className="block space-y-1 text-sm"><span>{resource === "inspections" ? "Instructions (optional)" : "Description (optional)"}</span><Textarea value={description} onChange={e=>setDescription(e.target.value)} maxLength={4000} rows={3}/></label>
        <div className="flex justify-end"><Button size="sm" type="submit" disabled={creating || !propertyId}>{creating ? <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden/> : <Send className="mr-2 h-4 w-4" aria-hidden/>}{resource === "inspections" ? "Schedule inspection" : "Create task"}</Button></div>
      </form>
    </CardContent></Card>}
    {!error && items.length===0 && <EmptyState icon={<Icon className="h-5 w-5" aria-hidden/>} title={"No " + titleText.toLowerCase()} description="New operational records will appear here when they are created for properties you can access."/>}
    <div className="space-y-3">{items.map(item=>{
      const choices=transitions[resource][item.status] ?? [];
      const heading=item.title ?? item.subject ?? titleText.slice(0,-1);
      const date=item.scheduled_at ?? item.due_at ?? item.created_at;
      return <Card key={item.id}><CardContent className="space-y-3 p-4 sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 space-y-1"><h3 className="font-medium">{heading}</h3><p className="text-xs text-muted-foreground">{item.category ? item.category.replace(/_/g," ") + " · " : ""}{new Date(date).toLocaleString()}</p><p className="text-sm text-muted-foreground">{item.description ?? item.instructions ?? ""}</p><p className="text-xs text-muted-foreground">{properties.find(property => property.id === item.property_id)?.name ?? "Property details unavailable"}</p></div>
          <div className="flex gap-2"><Badge variant={item.priority==="urgent"||item.priority==="high"?"destructive":"secondary"}>{item.priority ?? resource}</Badge><Badge variant={["completed","closed","resolved","cancelled","rejected"].includes(item.status)?"default":"outline"}>{item.status.replace(/_/g," ")}</Badge></div>
        </div>
        {resource==="inspections" && <section className="space-y-3 border-t pt-3">
          <h4 className="text-sm font-semibold">Inspection checklist</h4>
          {(item.inspection_checklist_items ?? []).length===0?<p className="text-sm text-muted-foreground">No checklist items recorded yet.</p>:<ul className="space-y-2">{(item.inspection_checklist_items ?? []).map(checklistItem=><li key={checklistItem.id} className="rounded-md bg-muted/40 p-3"><div className="flex flex-wrap justify-between gap-2"><span className="text-sm font-medium">{checklistItem.area}: {checklistItem.item}</span><Badge variant={checklistItem.condition==="poor"?"destructive":"outline"}>{checklistItem.condition.replace(/_/g," ")}</Badge></div>{checklistItem.notes&&<p className="mt-1 text-sm text-muted-foreground">{checklistItem.notes}</p>}</li>)}</ul>}
          <div className="grid gap-2 sm:grid-cols-2"><Input placeholder="Area (e.g. Kitchen)" value={checklistDrafts[item.id]?.area??""} onChange={e=>updateChecklistDraft(item.id,{area:e.target.value})}/><Input placeholder="Checklist item" value={checklistDrafts[item.id]?.item??""} onChange={e=>updateChecklistDraft(item.id,{item:e.target.value})}/></div>
          <div className="grid gap-2 sm:grid-cols-[1fr_2fr_auto]"><select className="h-10 rounded-md border bg-background px-3 text-sm" value={checklistDrafts[item.id]?.condition??"not_checked"} onChange={e=>updateChecklistDraft(item.id,{condition:e.target.value})}>{["good","fair","poor","not_applicable","not_checked"].map(v=><option key={v} value={v}>{v.replace(/_/g," ")}</option>)}</select><Input placeholder="Notes (optional)" value={checklistDrafts[item.id]?.notes??""} onChange={e=>updateChecklistDraft(item.id,{notes:e.target.value})}/><Button size="sm" variant="outline" onClick={()=>void addChecklistItem(item)} disabled={checklistSaving===item.id}>{checklistSaving===item.id?<Loader2 className="h-4 w-4 animate-spin" aria-hidden/>:"Add item"}</Button></div>
        </section>}
        {resource==="complaints" && <section className="space-y-2 border-t pt-3"><h4 className="text-sm font-semibold">Tenant evidence</h4>{(item.tenant_complaint_attachments??[]).length===0?<p className="text-xs text-muted-foreground">No evidence attached.</p>:<ul className="space-y-1">{(item.tenant_complaint_attachments??[]).map(file=><li key={file.id} className="flex flex-wrap items-center justify-between gap-2 rounded-md bg-muted/40 px-3 py-2"><span className="flex min-w-0 items-center gap-2">{file.preview_url?<Image src={file.preview_url} alt={"Preview of "+file.file_name} width={48} height={48} unoptimized className="h-12 w-12 shrink-0 rounded-md object-cover"/>:<span className="h-12 w-12 shrink-0 rounded-md bg-muted"/>}<span className="min-w-0 truncate text-xs">{file.file_name} · {(file.size_bytes/1024/1024).toFixed(1)} MB</span></span><Button size="sm" variant="ghost" disabled={downloadingEvidence===file.id} onClick={()=>void openEvidence(item.id,file.id)}>{downloadingEvidence===file.id?<Loader2 className="h-4 w-4 animate-spin" aria-hidden/>:"Open evidence"}</Button></li>)}</ul>}</section>}
        {resource==="complaints" && (item.tenant_complaint_updates ?? []).filter(u=>u.visibility==="tenant_visible" || role==="landlord" || role==="agent").map(u=><div key={u.id} className="rounded-md bg-muted/40 p-3"><p className="text-xs text-muted-foreground">{u.visibility==="internal"?"Internal":"Tenant visible"} · {new Date(u.created_at).toLocaleString()}</p><p className="whitespace-pre-wrap text-sm">{u.message}</p></div>)}
        {resource==="team-tasks" && (item.property_team_task_updates ?? []).map(update=><div key={update.id} className="rounded-md bg-muted/40 p-3"><p className="text-xs text-muted-foreground">{update.from_status.replace(/_/g," ")} → {update.to_status.replace(/_/g," ")} · {new Date(update.created_at).toLocaleString()}</p><p className="whitespace-pre-wrap text-sm">{update.message}</p></div>)}
        {choices.length>0 && <div className="space-y-2 border-t pt-3">
          <label className="block space-y-1 text-sm"><span>Next status</span><select className="h-9 w-full rounded-md border bg-background px-3" value={statuses[item.id] && choices.includes(statuses[item.id])?statuses[item.id]:choices[0]} onChange={e=>setStatuses(current=>({...current,[item.id]:e.target.value}))}>{choices.map(s=><option key={s} value={s}>{s.replace(/_/g," ")}</option>)}</select></label>
          <Textarea rows={2} maxLength={resource==="inspections"?8000:resource==="team-tasks"?2000:4000} value={notes[item.id]??""} onChange={e=>setNotes(current=>({...current,[item.id]:e.target.value}))} placeholder={resource==="inspections"?"Inspection outcome (optional)…":resource==="team-tasks"?"Describe the work completed or status change…":"Add a response to the complaint timeline…"}/>
          {resource==="complaints" && <label className="block space-y-1 text-sm"><span>Visibility</span><select className="h-9 w-full rounded-md border bg-background px-3" value={visibility[item.id]??"tenant_visible"} onChange={e=>setVisibility(current=>({...current,[item.id]:e.target.value as "tenant_visible"|"internal"}))}><option value="tenant_visible">Visible to tenant</option><option value="internal">Internal note</option></select></label>}
          <div className="flex justify-end"><Button size="sm" onClick={()=>void transition(item)} disabled={saving===item.id || (resource!=="inspections" && !(notes[item.id]??"").trim())}>{saving===item.id?<Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden/>:<Send className="mr-2 h-4 w-4" aria-hidden/>}Save update</Button></div>
        </div>}
      </CardContent></Card>;
    })}</div>
  </div>;
}
