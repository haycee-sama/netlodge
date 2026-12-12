"use client";

import * as React from "react";
import Link from "next/link";
import Image from "next/image";
import { AlertCircle, Download, FileText, Loader2, MessageSquareWarning, Paperclip, RefreshCw, Send, X } from "lucide-react";
import { toast } from "sonner";
import { PageHeader, EmptyState } from "@/components/shared/page-components";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { WorkspaceLoadingScreen } from "@/components/shared/workspace-loading-screen";

type Booking = { id:string; reference:string; status:string; check_in_date:string; check_out_date:string; property?:{name:string}|null; unit?:{unit_name_snapshot?:string}|null };
type Complaint = { id:string; subject:string; description:string; category:string; priority:string; status:string; created_at:string; tenant_complaint_updates?:Array<{id:string;visibility:string;message:string;created_at:string}> };
type ComplaintAttachment = { id:string; file_name:string; content_type:string; size_bytes:number; created_at:string; preview_url?:string|null };
const eligible = ["confirmed","checked_in","occupied","checked_out","completed"];

export default function StudentComplaintsPage() {
  const [bookings,setBookings]=React.useState<Booking[]>([]);
  const [complaints,setComplaints]=React.useState<Complaint[]>([]);
  const [bookingId,setBookingId]=React.useState("");
  const [category,setCategory]=React.useState("other");
  const [priority,setPriority]=React.useState("normal");
  const [subject,setSubject]=React.useState("");
  const [description,setDescription]=React.useState("");
  const [loading,setLoading]=React.useState(true);
  const [saving,setSaving]=React.useState(false);
  const [error,setError]=React.useState<string|null>(null);
  const [expanded,setExpanded]=React.useState<string|null>(null);
  const [evidenceFiles,setEvidenceFiles]=React.useState<File[]>([]);
  const [attachments,setAttachments]=React.useState<Record<string,ComplaintAttachment[]>>({});
  const [uploading,setUploading]=React.useState<string|null>(null);
  const [downloading,setDownloading]=React.useState<string|null>(null);

  const load=React.useCallback(async()=>{
    setLoading(true);setError(null);
    try{
      const [bookingResponse,complaintResponse]=await Promise.all([
        fetch("/api/v1/student/bookings?per_page=50",{credentials:"include",headers:{Accept:"application/json"}}),
        fetch("/api/v1/student/complaints?per_page=50",{credentials:"include",headers:{Accept:"application/json"}}),
      ]);
      const [bookingJson,complaintJson]=await Promise.all([
        bookingResponse.json().catch(()=>null) as Promise<{data?:Booking[];error?:{message?:string}}|null>,
        complaintResponse.json().catch(()=>null) as Promise<{data?:Complaint[];error?:{message?:string}}|null>,
      ]);
      if(!bookingResponse.ok) throw new Error(bookingJson?.error?.message??"Could not load bookings");
      if(!complaintResponse.ok) throw new Error(complaintJson?.error?.message??"Could not load complaints");
      if(!Array.isArray(bookingJson?.data) || !Array.isArray(complaintJson?.data)) {
        throw new Error("Complaint information returned an incomplete response. Please try again.");
      }
      setBookings(bookingJson.data.filter(b=>eligible.includes(b.status ?? "")));
      setComplaints(complaintJson.data);
    }catch(cause){setError(cause instanceof Error?cause.message:"Could not load complaints");}
    finally{setLoading(false);}
  },[]);
  React.useEffect(()=>{void load();},[load]);

  async function loadAttachments(complaintId:string){
    try{const response=await fetch(`/api/v1/student/complaints/${complaintId}/attachments`,{credentials:"include",headers:{Accept:"application/json"}});const json=await response.json().catch(()=>null) as {data?:ComplaintAttachment[];error?:{message?:string}}|null;if(!response.ok)throw new Error(json?.error?.message??"Could not load evidence");if(!Array.isArray(json?.data))throw new Error("Evidence list returned an unexpected response");const attachmentItems=json.data;setAttachments(current=>({...current,[complaintId]:attachmentItems}));}catch(cause){toast.error(cause instanceof Error?cause.message:"Could not load evidence");}
  }

  async function uploadEvidence(complaintId:string,files:File[]){
    if(files.length===0)return;setUploading(complaintId);let failed=0;
    for(const file of files){const form=new FormData();form.append("file",file);try{const response=await fetch(`/api/v1/student/complaints/${complaintId}/attachments`,{method:"POST",credentials:"include",body:form});const json=await response.json().catch(()=>null) as {error?:{message?:string}}|null;if(!response.ok)throw new Error(json?.error?.message??"Upload failed");}catch{failed++;}}
    setUploading(null);await loadAttachments(complaintId);
    if(failed===0)toast.success(`${files.length} evidence file${files.length===1?"":"s"} uploaded`);else toast.error(`${failed} file${failed===1?"":"s"} could not be uploaded. You can retry from this complaint.`);
  }

  async function openAttachment(complaintId:string,attachmentId:string){
    setDownloading(attachmentId);try{const response=await fetch(`/api/v1/student/complaints/${complaintId}/attachments/${attachmentId}`,{credentials:"include",headers:{Accept:"application/json"}});const json=await response.json().catch(()=>null) as {data?:{url:string};error?:{message?:string}}|null;if(!response.ok||!json?.data?.url)throw new Error(json?.error?.message??"Could not open evidence");window.location.assign(json.data.url);}catch(cause){toast.error(cause instanceof Error?cause.message:"Could not open evidence");}finally{setDownloading(null);}
  }

  async function submit(event:React.FormEvent){
    event.preventDefault();
    if(!bookingId){toast.error("Choose the booking related to this complaint.");return;}
    setSaving(true);
    try{
      const response=await fetch("/api/v1/student/complaints",{method:"POST",credentials:"include",headers:{"Content-Type":"application/json",Accept:"application/json"},body:JSON.stringify({booking_id:bookingId,category,priority,subject,description})});
      const json=await response.json().catch(()=>null) as {data?:{id:string};error?:{message?:string}}|null;
      if(!response.ok || !json?.data?.id) throw new Error(json?.error?.message??"Could not submit complaint");
      const complaintId=json.data.id;
      toast.success("Complaint submitted");
      setSubject("");setDescription("");setPriority("normal");setCategory("other");
      const selectedFiles=[...evidenceFiles];setEvidenceFiles([]);
      if(selectedFiles.length) await uploadEvidence(complaintId,selectedFiles);
      await load();
    }catch(cause){toast.error(cause instanceof Error?cause.message:"Could not submit complaint");}
    finally{setSaving(false);}
  }

  if(loading)return <WorkspaceLoadingScreen fullPage={false} message="Loading your complaints" />;
  return <div className="mx-auto max-w-4xl space-y-6">
    <PageHeader eyebrow="Student support" title="Complaints" description="Raise a concern about a property or your stay and follow the response from the property team." actions={<Button size="sm" variant="outline" onClick={()=>void load()}><RefreshCw className="mr-2 h-4 w-4" aria-hidden/>Refresh</Button>}/>
    {error&&<Card><CardContent className="flex flex-col items-start gap-3 p-4 text-sm sm:flex-row sm:items-center"><span className="flex items-center gap-2 text-destructive"><AlertCircle className="h-4 w-4 shrink-0" aria-hidden/>{error}</span><Button size="sm" variant="outline" onClick={()=>void load()}>Try again</Button></CardContent></Card>}
    <Card><CardContent className="p-4 sm:p-5"><form onSubmit={submit} className="space-y-3">
      <h2 className="font-semibold">Submit a complaint</h2>
      <label className="block space-y-1 text-sm"><span>Related booking</span><select required className="h-10 w-full rounded-md border bg-background px-3" value={bookingId} onChange={e=>setBookingId(e.target.value)}><option value="">Choose a booking</option>{bookings.map(b=><option key={b.id} value={b.id}>{b.reference || "Booking reference unavailable"} · {b.property?.name || "Property details unavailable"} · {(b.status || "status unavailable").replace(/_/g," ")}</option>)}</select>{bookings.length===0&&<p className="text-xs text-muted-foreground">No eligible bookings are available. Complaints must be linked to a confirmed or completed stay.</p>}</label>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block space-y-1 text-sm"><span>Category</span><select className="h-10 w-full rounded-md border bg-background px-3" value={category} onChange={e=>setCategory(e.target.value)}>{["noise","cleanliness","safety","utilities","staff_conduct","billing_query","neighbor_dispute","other"].map(v=><option key={v} value={v}>{v.replace(/_/g," ")}</option>)}</select></label>
        <label className="block space-y-1 text-sm"><span>Priority</span><select className="h-10 w-full rounded-md border bg-background px-3" value={priority} onChange={e=>setPriority(e.target.value)}>{["low","normal","high","urgent"].map(v=><option key={v} value={v}>{v}</option>)}</select></label>
      </div>
      <label className="block space-y-1 text-sm"><span>Subject</span><Input required minLength={5} maxLength={160} value={subject} onChange={e=>setSubject(e.target.value)} placeholder="Briefly describe the concern"/></label>
      <label className="block space-y-1 text-sm"><span>Details</span><Textarea required minLength={10} maxLength={8000} rows={4} value={description} onChange={e=>setDescription(e.target.value)} placeholder="Provide the details the property team needs to investigate…"/></label>
      <div className="space-y-2 rounded-lg border border-dashed p-3">
        <label className="flex cursor-pointer flex-wrap items-center gap-2 text-sm font-medium"><Paperclip className="h-4 w-4" aria-hidden/>Add evidence files <span className="font-normal text-muted-foreground">(optional, up to 5 files; 10 MB each)</span><input className="sr-only" type="file" multiple accept="image/jpeg,image/png,image/webp,application/pdf,text/plain" onChange={e=>{const picked=Array.from(e.target.files??[]);setEvidenceFiles(current=>[...current,...picked].slice(0,5));e.currentTarget.value="";}}/></label>
        <p className="text-xs text-muted-foreground">Images, PDF or text files. Evidence is private and visible only to authorized participants in the complaint.</p>
        {evidenceFiles.length>0&&<ul className="space-y-1">{evidenceFiles.map((file,index)=><li key={file.name+file.lastModified+index} className="flex min-w-0 items-center justify-between gap-2 rounded-md bg-muted/40 px-2 py-1.5 text-xs"><span className="flex min-w-0 items-center gap-2"><FileText className="h-4 w-4 shrink-0" aria-hidden/><span className="truncate">{file.name}</span><span className="shrink-0 text-muted-foreground">{(file.size/1024/1024).toFixed(1)} MB</span></span><button type="button" className="rounded p-1 hover:bg-muted" aria-label={"Remove "+file.name} onClick={()=>setEvidenceFiles(current=>current.filter((_,i)=>i!==index))}><X className="h-4 w-4" aria-hidden/></button></li>)}</ul>}
      </div>
      <div className="flex justify-end"><Button type="submit" size="sm" disabled={saving||!bookingId}>{saving?<Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden/>:<Send className="mr-2 h-4 w-4" aria-hidden/>}Submit complaint</Button></div>
    </form></CardContent></Card>
    {complaints.length===0?<EmptyState icon={<MessageSquareWarning className="h-5 w-5" aria-hidden/>} title="No complaints submitted" description="Your submitted concerns and responses will appear here."/>:<div className="space-y-3">{complaints.map(c=><Card key={c.id}><CardContent className="space-y-3 p-4">
      <button type="button" className="flex w-full items-start justify-between gap-3 text-left" onClick={()=>{const next=expanded===c.id?null:c.id;setExpanded(next);if(next&&!attachments[next])void loadAttachments(next);}} aria-expanded={expanded===c.id}>
        <div className="min-w-0 space-y-1"><h3 className="font-medium">{c.subject}</h3><p className="text-xs text-muted-foreground">{c.category.replace(/_/g," ")} · {new Date(c.created_at).toLocaleString()}</p></div>
        <div className="flex shrink-0 gap-2"><Badge variant={c.priority==="urgent"||c.priority==="high"?"destructive":"secondary"}>{c.priority}</Badge><Badge variant={["resolved","closed","rejected"].includes(c.status)?"default":"outline"}>{c.status}</Badge></div>
      </button>
      {expanded===c.id&&<div className="space-y-3 border-t pt-3"><p className="whitespace-pre-wrap text-sm">{c.description}</p><div className="space-y-2"><div className="flex flex-wrap items-center justify-between gap-2"><h4 className="text-sm font-semibold">Evidence</h4><label className="inline-flex cursor-pointer items-center gap-1 text-xs font-medium text-primary"><Paperclip className="h-3.5 w-3.5" aria-hidden/>Add files<input className="sr-only" type="file" multiple accept="image/jpeg,image/png,image/webp,application/pdf,text/plain" disabled={uploading===c.id} onChange={e=>{const picked=Array.from(e.target.files??[]);e.currentTarget.value="";void uploadEvidence(c.id,picked.slice(0,5));}}/></label></div>{uploading===c.id&&<p className="text-xs text-muted-foreground">Uploading evidence…</p>}{(attachments[c.id]??[]).length===0?<p className="text-xs text-muted-foreground">No evidence files attached.</p>:<ul className="space-y-1">{attachments[c.id].map(file=><li key={file.id} className="flex items-center justify-between gap-2 rounded-md bg-muted/40 px-2 py-2"><span className="flex min-w-0 items-center gap-2">{file.preview_url?<Image src={file.preview_url} alt={"Preview of "+file.file_name} width={48} height={48} unoptimized className="h-12 w-12 shrink-0 rounded-md object-cover"/>:<FileText className="h-5 w-5 shrink-0 text-muted-foreground" aria-hidden/>}<span className="min-w-0 truncate text-xs">{file.file_name} · {(file.size_bytes/1024/1024).toFixed(1)} MB</span></span><Button size="sm" variant="ghost" disabled={downloading===file.id} onClick={()=>void openAttachment(c.id,file.id)}><Download className="mr-1 h-3.5 w-3.5" aria-hidden/>{downloading===file.id?"Opening":"Open"}</Button></li>)}</ul>}</div><h4 className="text-sm font-semibold">Property team response</h4>{(c.tenant_complaint_updates??[]).filter(u=>u.visibility==="tenant_visible").length===0?<p className="text-sm text-muted-foreground">No response has been posted yet.</p>:(c.tenant_complaint_updates??[]).filter(u=>u.visibility==="tenant_visible").map(u=><div key={u.id} className="rounded-md bg-muted/40 p-3"><p className="text-xs text-muted-foreground">{new Date(u.created_at).toLocaleString()}</p><p className="whitespace-pre-wrap text-sm">{u.message}</p></div>)}<div className="flex flex-wrap gap-2 pt-1">
        <Button asChild size="sm" variant="outline"><Link href="/student/messages">Open messages</Link></Button>
        <Button asChild size="sm" variant="outline"><Link href="/student/support">Contact support</Link></Button>
      </div></div>}
    </CardContent></Card>)}</div>}
  </div>;
}
