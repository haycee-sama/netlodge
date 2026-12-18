"use client";

import { useState } from "react";
import { Activity, ArrowDown, Check, Copy, Maximize2, Pause, Play, RotateCcw, Sparkles, Zap } from "lucide-react";

type LoaderKey = "orbit" | "portal" | "constellation" | "liquid" | "type" | "blocks" | "ring" | "skeleton" | "wave" | "cube" | "monogram" | "key" | "blueprint" | "windows" | "wordmark" | "skyline" | "compass" | "floorplan" | "arrival" | "ripple" | "ladder" | "glyph";

const concepts: { id: LoaderKey; name: string; family: string; note: string; bestFor: string }[] = [
  { id: "orbit", name: "Orbital home", family: "Brand signature", note: "A home mark with satellites tracing a quiet orbit.", bestFor: "Full-page waits" },
  { id: "portal", name: "The portal", family: "Spatial motion", note: "A doorway opens and closes like a little threshold.", bestFor: "Page transitions" },
  { id: "constellation", name: "Constellation", family: "Generative", note: "Points connect into a living network.", bestFor: "Dashboard boot-up" },
  { id: "liquid", name: "Liquid glass", family: "Atmospheric", note: "A fluid, refracting blob with a soft glow.", bestFor: "Premium moments" },
  { id: "type", name: "Kinetic type", family: "Typography", note: "The NetLodge wordmark arrives in a staggered rhythm.", bestFor: "Branded loading" },
  { id: "blocks", name: "Modular pulse", family: "Geometric", note: "A shifting architectural grid builds and unbuilds.", bestFor: "Compact inline waits" },
  { id: "ring", name: "Progress orbit", family: "Progress", note: "A precise ring with a moving highlight and live percentage.", bestFor: "Uploads and tasks" },
  { id: "skeleton", name: "Living skeleton", family: "Content-aware", note: "A property card takes shape before its content arrives.", bestFor: "Data fetching" },
  { id: "wave", name: "Signal wave", family: "Minimal motion", note: "A soft wave of light passes through a row of points.", bestFor: "Buttons and small spaces" },
  { id: "cube", name: "Isometric stack", family: "3D illusion", note: "Layered tiles rotate like a tiny architectural model.", bestFor: "Dashboard boot-up" },
  { id: "monogram", name: "The NL monogram", family: "Brand identity", note: "The N and L interlock, unfold and lock into a confident signature.", bestFor: "First app launch" },
  { id: "key", name: "Key to your stay", family: "Brand storytelling", note: "A golden key makes one elegant orbit around a tiny home.", bestFor: "Booking confirmation waits" },
  { id: "blueprint", name: "Blueprint reveal", family: "Architectural", note: "A home is drafted line by line, as if NetLodge is drawing your next stay.", bestFor: "Property discovery" },
  { id: "windows", name: "Lights are on", family: "Warm & human", note: "Windows illuminate one after another in a quiet little lodge.", bestFor: "Evening and welcome states" },
  { id: "wordmark", name: "Wordmark journey", family: "Signature typography", note: "NETLODGE travels along a glowing path and resolves into the full name.", bestFor: "Branded transitions" },
  { id: "skyline", name: "Lodge skyline", family: "Architectural motion", note: "A row of tiny homes rises at different heights, creating a living neighbourhood silhouette.", bestFor: "Homepage and search loading" },
  { id: "compass", name: "Find your north", family: "Wayfinding", note: "A refined compass needle sweeps toward a destination while its outer ring breathes.", bestFor: "Location search" },
  { id: "floorplan", name: "Blueprint grid", family: "Spatial design", note: "A floor plan assembles from glowing walls and room divisions.", bestFor: "Property details and inventory" },
  { id: "arrival", name: "The arrival", family: "Storytelling", note: "A small location marker glides along a path and lands at a welcoming home.", bestFor: "Booking and navigation" },
  { id: "ripple", name: "Welcome ripple", family: "Ambient motion", note: "Soft concentric rings expand from the NetLodge home mark like a calm welcome signal.", bestFor: "Background refresh" },
  { id: "ladder", name: "Level by level", family: "Progressive build", note: "A vertical stack of floors builds upward one illuminated level at a time.", bestFor: "Dashboard and setup progress" },
  { id: "glyph", name: "Living N", family: "Brand mark", note: "A custom N-shaped ribbon folds through space and settles into the NetLodge signature.", bestFor: "Compact branded loader" },
];

function Preview({ id }: { id: LoaderKey }) {
  if (id === "orbit") return <div className="lab-orbit"><div className="lab-orbit-core"><HomeGlyph /></div><i /><i /><i /></div>;
  if (id === "portal") return <div className="lab-portal"><span /><span /><span /><b><HomeGlyph /></b></div>;
  if (id === "constellation") return <div className="lab-stars"><i /><i /><i /><i /><i /><i /><i /><svg viewBox="0 0 180 100" aria-hidden="true"><path d="M18 60 53 20 91 68 130 25 160 62M53 20 130 25M18 60 91 68 160 62" /></svg></div>;
  if (id === "liquid") return <div className="lab-liquid"><span /><span /><span /></div>;
  if (id === "type") return <div className="lab-type"><span>N</span><span>e</span><span>t</span><span>L</span><span>o</span><span>d</span><span>g</span><span>e</span></div>;
  if (id === "blocks") return <div className="lab-blocks">{Array.from({ length: 9 }, (_, i) => <i key={i} style={{ animationDelay: `${i * 75}ms` }} />)}</div>;
  if (id === "ring") return <div className="lab-ring"><span>68<small>%</small></span></div>;
  if (id === "skeleton") return <div className="lab-skeleton"><div className="lab-skeleton-photo" /><div className="lab-skeleton-lines"><i /><i /><i /></div><div className="lab-skeleton-chip" /></div>;
  if (id === "wave") return <div className="lab-wave">{Array.from({ length: 7 }, (_, i) => <i key={i} style={{ animationDelay: `${i * 100}ms` }} />)}</div>;
  if (id === "monogram") return <div className="lab-monogram"><b>N</b><b>L</b><i /></div>;
  if (id === "key") return <div className="lab-key"><div className="lab-key-home"><HomeGlyph /></div><div className="lab-key-shaft"><i /><i /></div></div>;
  if (id === "blueprint") return <div className="lab-blueprint"><svg viewBox="0 0 150 110" aria-hidden="true"><path d="M18 54 75 12l57 42M31 48v49h88V48M61 97V65h28v32M48 55h12v12H48zM96 55h12v12H96z" /></svg><i /><i /><i /></div>;
  if (id === "windows") return <div className="lab-windows"><div className="lab-windows-roof" /><div className="lab-windows-house"><i /><i /><i /><i /><b /></div></div>;
  if (id === "wordmark") return <div className="lab-wordmark"><span>NETLODGE</span><i /></div>;
  if (id === "skyline") return <div className="lab-skyline"><i/><i/><i/><i/><i/><b/></div>;
  if (id === "compass") return <div className="lab-compass"><i/><b>N</b><span>✦</span></div>;
  if (id === "floorplan") return <div className="lab-floorplan"><i/><i/><i/><i/><b/></div>;
  if (id === "arrival") return <div className="lab-arrival"><svg viewBox="0 0 180 80" aria-hidden="true"><path d="M10 60C40 60 45 18 82 18s38 42 88 42"/></svg><i/><b><HomeGlyph/></b></div>;
  if (id === "ripple") return <div className="lab-ripple"><i/><i/><i/><b><HomeGlyph/></b></div>;
  if (id === "ladder") return <div className="lab-ladder"><i/><i/><i/><i/><i/></div>;
  if (id === "glyph") return <div className="lab-glyph"><b>N</b><i/></div>;
  return <div className="lab-cube"><i /><i /><i /><i /></div>;
}

function HomeGlyph() {
  return <svg viewBox="0 0 32 32" aria-hidden="true"><path d="m4 15 12-10 12 10M8 13v14h16V13M13 27v-9h6v9" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" /></svg>;
}

export function LoaderLab() {
  const [motion, setMotion] = useState(true);
  const [selected, setSelected] = useState<LoaderKey>("orbit");
  const [speed, setSpeed] = useState("normal");
  const [showOverlay, setShowOverlay] = useState(false);
  const current = concepts.find((item) => item.id === selected)!;

  return (
    <div className="loader-lab min-h-screen bg-[#f4f5ef] text-[#17251f] dark:bg-[#101a17] dark:text-[#f2f4ec]">
      <style jsx global>{`
        .loader-lab { --lab-green:#1c7658; --lab-gold:#d7ad63; --lab-ink:#17251f; }
        .loader-lab .lab-card { background:rgba(255,255,255,.78); border:1px solid rgba(26,55,43,.10); box-shadow:0 12px 36px -30px rgba(12,35,27,.35); }
        .dark .loader-lab .lab-card { background:rgba(255,255,255,.045); border-color:rgba(255,255,255,.09); }
        .loader-lab .lab-stage { height:154px; display:grid; place-items:center; overflow:hidden; position:relative; border-radius:16px; background:radial-gradient(circle at 50% 48%,rgba(28,118,88,.10),transparent 58%),linear-gradient(135deg,rgba(255,255,255,.8),rgba(232,237,226,.65)); }
        .dark .loader-lab .lab-stage { background:radial-gradient(circle at 50% 48%,rgba(42,155,111,.15),transparent 58%),linear-gradient(135deg,rgba(255,255,255,.045),rgba(255,255,255,.015)); }
        .loader-lab .lab-orbit { width:100px;height:100px;position:relative;display:grid;place-items:center; }
        .loader-lab .lab-orbit-core { width:46px;height:46px;border-radius:15px;background:#e6f1e9;color:#1c7658;display:grid;place-items:center;box-shadow:0 8px 22px #1c76582b; }
        .loader-lab .lab-orbit-core svg { width:26px;height:26px; }
        .loader-lab .lab-orbit:before,.loader-lab .lab-orbit:after { content:"";position:absolute;inset:7px;border:1px solid #1c76584d;border-radius:50%;transform:rotate(-28deg) scaleY(.48); }
        .loader-lab .lab-orbit:after { inset:-2px 14px;border-color:#d7ad6380;transform:rotate(54deg) scaleY(.48); }
        .loader-lab .lab-orbit i { position:absolute;width:8px;height:8px;border-radius:50%;background:#d7ad63;top:0;left:46px;transform-origin:4px 50px;animation:lab-spin 2.8s linear infinite; }
        .loader-lab .lab-orbit i:nth-of-type(2) { background:#1c7658;animation-duration:3.8s;animation-direction:reverse;transform:rotate(120deg); }
        .loader-lab .lab-orbit i:nth-of-type(3) { background:#a9c7b2;animation-duration:4.5s;transform:rotate(240deg); }
        .loader-lab .lab-portal { width:100px;height:100px;position:relative;display:grid;place-items:center; }
        .loader-lab .lab-portal span { position:absolute;width:56px;height:78px;border:1px solid #1c7658;border-radius:50% 50% 8px 8px;transform:perspective(100px) rotateY(0deg);animation:lab-door 2s ease-in-out infinite; }
        .loader-lab .lab-portal span:nth-child(2) { animation-delay:.18s;opacity:.55;transform:scale(.82);border-color:#d7ad63; }
        .loader-lab .lab-portal span:nth-child(3) { animation-delay:.36s;opacity:.25;transform:scale(.64); }
        .loader-lab .lab-portal b { width:42px;height:42px;border-radius:13px;background:#e6f1e9;color:#1c7658;display:grid;place-items:center;z-index:2;box-shadow:0 8px 22px #1c76582b; }
        .loader-lab .lab-portal b svg { width:25px;height:25px; }
        .loader-lab .lab-stars { width:180px;height:100px;position:relative; }
        .loader-lab .lab-stars svg { position:absolute;inset:0;width:100%;height:100%;overflow:visible; }
        .loader-lab .lab-stars path { fill:none;stroke:#77a88e;stroke-width:1.3;stroke-dasharray:5 6;animation:lab-dash 5s linear infinite; }
        .loader-lab .lab-stars i { position:absolute;width:7px;height:7px;border-radius:50%;background:#d7ad63;box-shadow:0 0 16px #d7ad63;animation:lab-twinkle 1.8s ease-in-out infinite alternate; }
        .loader-lab .lab-stars i:nth-child(1){left:8%;top:56%}.loader-lab .lab-stars i:nth-child(2){left:28%;top:12%;animation-delay:.3s}.loader-lab .lab-stars i:nth-child(3){left:49%;top:66%;animation-delay:.6s}.loader-lab .lab-stars i:nth-child(4){left:71%;top:18%;animation-delay:.9s}.loader-lab .lab-stars i:nth-child(5){left:88%;top:58%;animation-delay:1.2s}.loader-lab .lab-stars i:nth-child(6){left:70%;top:77%;animation-delay:.5s}.loader-lab .lab-stars i:nth-child(7){left:18%;top:85%;animation-delay:.8s}
        .loader-lab .lab-liquid { width:92px;height:92px;position:relative;filter:blur(.2px); }
        .loader-lab .lab-liquid span { position:absolute;inset:8px;border-radius:42% 58% 63% 37%/43% 42% 58% 57%;background:linear-gradient(135deg,#1c7658,#8bb99a 55%,#d7ad63);box-shadow:inset -8px -8px 20px #174c3940,0 12px 28px #1c76582b;animation:lab-morph 5s ease-in-out infinite; }
        .loader-lab .lab-liquid span:nth-child(2){inset:19px;background:linear-gradient(135deg,#e6f1e9aa,#ffffff22);animation-delay:-1.7s;mix-blend-mode:screen}
        .loader-lab .lab-liquid span:nth-child(3){inset:34px;background:#f4f5ef66;animation-delay:-3.1s}
        .loader-lab .lab-type {display:flex;gap:2px;align-items:center;font-size:25px;font-weight:750;letter-spacing:-1.8px;color:#1c7658}
        .loader-lab .lab-type span {animation:lab-rise 1.2s ease-in-out infinite;animation-delay:calc(var(--i,0)*90ms)}
        .loader-lab .lab-type span:nth-child(2){animation-delay:.09s}.loader-lab .lab-type span:nth-child(3){animation-delay:.18s}.loader-lab .lab-type span:nth-child(4){animation-delay:.27s}.loader-lab .lab-type span:nth-child(5){animation-delay:.36s}.loader-lab .lab-type span:nth-child(6){animation-delay:.45s}.loader-lab .lab-type span:nth-child(7){animation-delay:.54s}.loader-lab .lab-type span:nth-child(8){animation-delay:.63s;color:#c29548}
        .loader-lab .lab-blocks {display:grid;grid-template-columns:repeat(3,17px);gap:5px;transform:rotate(-12deg)}
        .loader-lab .lab-blocks i {width:17px;height:17px;border-radius:5px;background:#1c7658;animation:lab-block 1.2s ease-in-out infinite}
        .loader-lab .lab-blocks i:nth-child(3n+2){background:#9bbda5}.loader-lab .lab-blocks i:nth-child(3n){background:#d7ad63}
        .loader-lab .lab-ring {width:82px;height:82px;border-radius:50%;display:grid;place-items:center;background:conic-gradient(#1c7658 0 68%,#d7ad6333 68% 100%);position:relative;animation:lab-spin 4s linear infinite}
        .loader-lab .lab-ring:before {content:"";position:absolute;inset:6px;border-radius:50%;background:#f5f6f0}
        .dark .loader-lab .lab-ring:before {background:#17231e}
        .loader-lab .lab-ring span {position:relative;font-weight:700;font-size:19px;color:#1c7658;animation:lab-spin 4s linear infinite reverse}
        .loader-lab .lab-ring small {font-size:10px;margin-left:1px}
        .loader-lab .lab-skeleton {width:190px;display:grid;grid-template-columns:76px 1fr;gap:11px;align-items:center}
        .loader-lab .lab-skeleton-photo,.loader-lab .lab-skeleton-lines i,.loader-lab .lab-skeleton-chip {background:linear-gradient(100deg,#dfe7df 20%,#f7faf4 42%,#dfe7df 64%);background-size:220% 100%;animation:lab-shimmer 1.5s linear infinite}
        .dark .loader-lab .lab-skeleton-photo,.dark .loader-lab .lab-skeleton-lines i,.dark .loader-lab .lab-skeleton-chip {background:linear-gradient(100deg,#273a31 20%,#3b5145 42%,#273a31 64%);background-size:220% 100%}
        .loader-lab .lab-skeleton-photo {height:67px;border-radius:10px;grid-row:span 2}
        .loader-lab .lab-skeleton-lines {display:grid;gap:8px}.loader-lab .lab-skeleton-lines i {height:7px;border-radius:9px}.loader-lab .lab-skeleton-lines i:nth-child(2){width:78%}.loader-lab .lab-skeleton-lines i:nth-child(3){width:52%}
        .loader-lab .lab-skeleton-chip {height:17px;width:48px;border-radius:20px}
        .loader-lab .lab-wave {display:flex;gap:8px;align-items:center;height:60px}
        .loader-lab .lab-wave i {width:8px;height:8px;border-radius:50%;background:#1c7658;animation:lab-wave 1s ease-in-out infinite}
        .loader-lab .lab-wave i:nth-child(2n){background:#d7ad63}
        .loader-lab .lab-cube {width:86px;height:86px;position:relative;transform-style:preserve-3d;transform:rotateX(58deg) rotateZ(45deg);animation:lab-cube 4s ease-in-out infinite}
        .loader-lab .lab-cube i {position:absolute;width:36px;height:36px;border:1px solid #1c7658;background:#1c765822;border-radius:5px}
        .loader-lab .lab-cube i:nth-child(1){left:0;top:0}.loader-lab .lab-cube i:nth-child(2){right:0;top:0;background:#d7ad6340;border-color:#d7ad63}.loader-lab .lab-cube i:nth-child(3){left:0;bottom:0;background:#9bbda566}.loader-lab .lab-cube i:nth-child(4){right:0;bottom:0}
        .loader-lab .lab-monogram { position:relative;width:96px;height:78px;display:flex;align-items:center;justify-content:center;color:#1c7658;font-size:56px;font-weight:850;letter-spacing:-15px;text-shadow:0 8px 20px #1c76582b; }
        .loader-lab .lab-monogram b:first-child { animation:lab-letter-n 2.4s cubic-bezier(.65,0,.35,1) infinite; }
        .loader-lab .lab-monogram b:nth-child(2) { color:#d7ad63;animation:lab-letter-l 2.4s cubic-bezier(.65,0,.35,1) infinite; }
        .loader-lab .lab-monogram i { position:absolute;inset:5px 14px;border:1px solid #1c76584d;border-radius:22px;transform:rotate(-9deg);animation:lab-frame 2.4s ease-in-out infinite; }
        .loader-lab .lab-key { width:120px;height:90px;position:relative;display:grid;place-items:center;animation:lab-key-orbit 3.2s ease-in-out infinite; }
        .loader-lab .lab-key-home { width:48px;height:48px;border-radius:15px;background:#e6f1e9;color:#1c7658;display:grid;place-items:center;box-shadow:0 8px 22px #1c76582b; }
        .loader-lab .lab-key-home svg {width:28px;height:28px}
        .loader-lab .lab-key-shaft {position:absolute;width:48px;height:8px;left:73px;top:37px;border-radius:10px;background:#d7ad63;transform:rotate(-35deg);transform-origin:left center;box-shadow:0 3px 9px #d7ad6355}
        .loader-lab .lab-key-shaft:before {content:"";position:absolute;width:18px;height:18px;border:5px solid #d7ad63;border-radius:50%;left:-13px;top:-5px;background:transparent}
        .loader-lab .lab-key-shaft i {position:absolute;right:4px;top:7px;width:5px;height:9px;background:#d7ad63}.loader-lab .lab-key-shaft i:nth-child(2){right:13px;top:7px}
        .loader-lab .lab-blueprint {width:150px;height:110px;position:relative;display:grid;place-items:center}
        .loader-lab .lab-blueprint svg {width:100%;height:100%;overflow:visible;fill:none;stroke:#1c7658;stroke-width:2;stroke-linecap:round;stroke-linejoin:round;stroke-dasharray:360;stroke-dashoffset:360;animation:lab-draw 3s ease-in-out infinite}
        .loader-lab .lab-blueprint i {position:absolute;width:5px;height:5px;border-radius:50%;background:#d7ad63;animation:lab-twinkle 1s infinite alternate}.loader-lab .lab-blueprint i:nth-of-type(1){left:12%;top:49%}.loader-lab .lab-blueprint i:nth-of-type(2){right:10%;top:49%;animation-delay:.3s}.loader-lab .lab-blueprint i:nth-of-type(3){left:49%;bottom:2%;animation-delay:.6s}
        .loader-lab .lab-windows {width:104px;height:96px;position:relative;display:grid;place-items:end center}
        .loader-lab .lab-windows-roof {position:absolute;top:3px;width:75px;height:75px;border-left:5px solid #1c7658;border-top:5px solid #1c7658;transform:rotate(45deg);border-radius:4px}
        .loader-lab .lab-windows-house {position:relative;width:88px;height:61px;border:3px solid #1c7658;border-top:0;border-radius:2px 2px 8px 8px;background:#1c76580a;display:grid;grid-template-columns:1fr 1fr;gap:7px;padding:8px 10px}
        .loader-lab .lab-windows-house i {border-radius:3px;background:#d7ad6333;border:1px solid #d7ad63;animation:lab-light 2.4s ease-in-out infinite}
        .loader-lab .lab-windows-house i:nth-child(2){animation-delay:.4s}.loader-lab .lab-windows-house i:nth-child(3){animation-delay:.8s}.loader-lab .lab-windows-house i:nth-child(4){animation-delay:1.2s}
        .loader-lab .lab-windows-house b {position:absolute;bottom:0;left:37px;width:15px;height:29px;border:2px solid #1c7658;border-bottom:0;border-radius:8px 8px 0 0;background:#d7ad6330}
        .loader-lab .lab-wordmark {position:relative;color:#1c7658;font-size:21px;font-weight:850;letter-spacing:3px;padding:12px 4px;overflow:hidden}
        .loader-lab .lab-wordmark span {animation:lab-word-reveal 2.8s ease-in-out infinite}
        .loader-lab .lab-wordmark i {position:absolute;left:-30%;right:100%;bottom:7px;height:2px;background:#d7ad63;box-shadow:0 0 12px #d7ad63;animation:lab-word-line 2.8s ease-in-out infinite}
        @keyframes lab-letter-n {0%,100%{transform:translateX(5px) rotate(-8deg)}50%{transform:translateX(-5px) rotate(0)}}
        @keyframes lab-letter-l {0%,100%{transform:translateX(-5px) rotate(8deg)}50%{transform:translateX(5px) rotate(0)}}
        @keyframes lab-frame {0%,100%{transform:rotate(-9deg) scale(.88);opacity:.35}50%{transform:rotate(0) scale(1);opacity:1}}
        @keyframes lab-key-orbit {0%,100%{transform:rotate(-14deg) translateY(2px)}50%{transform:rotate(14deg) translateY(-5px)}}
        @keyframes lab-draw {0%{stroke-dashoffset:360;opacity:.25}65%,100%{stroke-dashoffset:0;opacity:1}}
        @keyframes lab-light {0%,25%,100%{background:#d7ad6333;box-shadow:none}45%,75%{background:#f4d48e;box-shadow:0 0 13px #d7ad63}}
        @keyframes lab-word-reveal {0%,15%{opacity:.2;letter-spacing:8px;filter:blur(3px)}55%,100%{opacity:1;letter-spacing:3px;filter:blur(0)}}
        @keyframes lab-word-line {0%{left:-30%;right:100%}60%,100%{left:0;right:0}}
        .loader-lab .lab-skyline{height:78px;display:flex;align-items:end;gap:7px;position:relative;padding:0 8px 8px;border-bottom:1px solid #1c765866}.loader-lab .lab-skyline i{width:22px;height:35px;border:1px solid #1c7658;border-radius:5px 5px 1px 1px;background:repeating-linear-gradient(90deg,transparent 0 6px,#d7ad6380 7px 9px);animation:lab-risehouse 2.2s ease-in-out infinite}.loader-lab .lab-skyline i:nth-child(2){height:53px;animation-delay:.25s}.loader-lab .lab-skyline i:nth-child(3){height:42px;animation-delay:.5s}.loader-lab .lab-skyline i:nth-child(4){height:63px;animation-delay:.75s}.loader-lab .lab-skyline i:nth-child(5){height:31px;animation-delay:1s}.loader-lab .lab-skyline b{position:absolute;right:-1px;top:-2px;width:8px;height:8px;border-radius:50%;background:#d7ad63;box-shadow:0 0 15px #d7ad63}
        .loader-lab .lab-compass{width:92px;height:92px;border:1px solid #1c765866;border-radius:50%;display:grid;place-items:center;position:relative;background:radial-gradient(circle,#1c765810,transparent 65%);animation:lab-compass 6s linear infinite}.loader-lab .lab-compass:before,.loader-lab .lab-compass:after{content:"";position:absolute;background:#1c76584d}.loader-lab .lab-compass:before{width:1px;height:100%}.loader-lab .lab-compass:after{height:1px;width:100%}.loader-lab .lab-compass i{position:absolute;width:3px;height:34px;background:linear-gradient(#d7ad63 50%,#1c7658 50%);clip-path:polygon(50% 0,100% 100%,50% 78%,0 100%);animation:lab-needle 2.4s ease-in-out infinite}.loader-lab .lab-compass b{position:absolute;top:5px;font-size:9px;color:#1c7658}.loader-lab .lab-compass span{position:absolute;bottom:10px;color:#d7ad63}
        .loader-lab .lab-floorplan{width:112px;height:76px;border:2px solid #1c7658;position:relative;display:grid;grid-template-columns:1fr 1fr;grid-template-rows:1fr 1fr;padding:5px;gap:5px;transform:perspective(150px) rotateX(12deg)}.loader-lab .lab-floorplan i{border:1px solid #d7ad63;background:#1c765814;animation:lab-room 1.8s infinite}.loader-lab .lab-floorplan i:nth-child(2){animation-delay:.3s}.loader-lab .lab-floorplan i:nth-child(3){animation-delay:.6s}.loader-lab .lab-floorplan i:nth-child(4){animation-delay:.9s}.loader-lab .lab-floorplan b{position:absolute;left:50%;top:0;bottom:0;border-left:2px solid #1c7658}
        .loader-lab .lab-arrival{width:180px;height:80px;position:relative}.loader-lab .lab-arrival svg{width:100%;height:100%}.loader-lab .lab-arrival path{fill:none;stroke:#1c7658;stroke-width:2;stroke-dasharray:5 6;animation:lab-route 2.5s linear infinite}.loader-lab .lab-arrival i{position:absolute;left:10%;top:64%;width:8px;height:8px;border-radius:50%;background:#d7ad63;animation:lab-travel 2.6s ease-in-out infinite}.loader-lab .lab-arrival b{position:absolute;right:3%;top:4%;width:30px;height:30px;display:grid;place-items:center;border-radius:10px;background:#e6f1e9;color:#1c7658}.loader-lab .lab-arrival b svg{width:20px;height:20px}
        .loader-lab .lab-ripple{width:100px;height:100px;position:relative;display:grid;place-items:center}.loader-lab .lab-ripple i{position:absolute;inset:10px;border:1px solid #1c7658;border-radius:50%;animation:lab-ripple 2.4s ease-out infinite}.loader-lab .lab-ripple i:nth-child(2){animation-delay:.8s}.loader-lab .lab-ripple i:nth-child(3){animation-delay:1.6s}.loader-lab .lab-ripple b{width:38px;height:38px;display:grid;place-items:center;border-radius:12px;background:#e6f1e9;color:#1c7658;z-index:1}.loader-lab .lab-ripple svg{width:23px;height:23px}
        .loader-lab .lab-ladder{display:flex;align-items:end;gap:7px;height:80px;padding:0 8px;border-bottom:1px solid #1c765866}.loader-lab .lab-ladder i{width:15px;height:18px;border:1px solid #1c7658;border-radius:3px 3px 0 0;background:#1c765822;animation:lab-level 2s ease-in-out infinite}.loader-lab .lab-ladder i:nth-child(2){height:30px;animation-delay:.2s}.loader-lab .lab-ladder i:nth-child(3){height:43px;animation-delay:.4s}.loader-lab .lab-ladder i:nth-child(4){height:56px;animation-delay:.6s}.loader-lab .lab-ladder i:nth-child(5){height:70px;animation-delay:.8s}
        .loader-lab .lab-glyph{width:78px;height:78px;border:1px solid #1c765855;border-radius:20px;display:grid;place-items:center;position:relative;background:linear-gradient(135deg,#e6f1e9,#fff);perspective:180px}.loader-lab .lab-glyph b{font-size:54px;line-height:1;font-weight:900;color:#1c7658;animation:lab-glyph 2.8s ease-in-out infinite;text-shadow:3px 2px #d7ad63}.loader-lab .lab-glyph i{position:absolute;inset:-7px;border:1px solid #d7ad6380;border-radius:25px;animation:lab-spin 8s linear infinite}
        @keyframes lab-risehouse{0%,100%{transform:translateY(4px);opacity:.55}50%{transform:translateY(-3px);opacity:1}}
        @keyframes lab-compass{to{transform:rotate(360deg)}}@keyframes lab-needle{0%,100%{transform:rotate(-35deg)}50%{transform:rotate(35deg)}}
        @keyframes lab-travel{0%{left:10%;top:64%}50%{left:48%;top:12%}100%{left:88%;top:64%}}
        @keyframes lab-ripple{0%{transform:scale(.25);opacity:.8}100%{transform:scale(1.25);opacity:0}}
        @keyframes lab-level{0%,100%{opacity:.35;transform:scaleY(.75);transform-origin:bottom}50%{opacity:1;transform:scaleY(1);transform-origin:bottom}}
        @keyframes lab-glyph{0%,100%{transform:rotateY(0) rotateZ(0)}50%{transform:rotateY(180deg) rotateZ(-8deg)}}
        @keyframes lab-spin {to{transform:rotate(360deg)}}
        @keyframes lab-door {0%,100%{transform:perspective(100px) rotateY(-24deg) scaleY(.94);opacity:.45}50%{transform:perspective(100px) rotateY(24deg) scaleY(1.04);opacity:1}}
        @keyframes lab-dash {to{stroke-dashoffset:-44}}
        @keyframes lab-twinkle {from{opacity:.25;transform:scale(.6)}to{opacity:1;transform:scale(1.4)}}
        @keyframes lab-morph {0%,100%{border-radius:42% 58% 63% 37%/43% 42% 58% 57%;transform:rotate(0) scale(.96)}50%{border-radius:61% 39% 38% 62%/54% 63% 37% 46%;transform:rotate(120deg) scale(1.04)}}
        @keyframes lab-rise {0%,100%{transform:translateY(0);opacity:.55}50%{transform:translateY(-8px);opacity:1}}
        @keyframes lab-block {0%,100%{transform:scale(.62);opacity:.45}50%{transform:scale(1);opacity:1}}
        @keyframes lab-shimmer {to{background-position-x:-220%}}
        @keyframes lab-wave {0%,100%{transform:translateY(0) scale(.75);opacity:.5}50%{transform:translateY(-14px) scale(1.25);opacity:1}}
        @keyframes lab-cube {0%,100%{transform:rotateX(58deg) rotateZ(45deg) translateY(0)}50%{transform:rotateX(58deg) rotateZ(135deg) translateY(-5px)}}
        .loader-lab.lab-paused .lab-stage * {animation-play-state:paused!important}
        .loader-lab.lab-slow .lab-stage * {animation-duration:2.2s!important}
        .loader-lab.lab-fast .lab-stage * {animation-duration:.55s!important}
        @media(prefers-reduced-motion:reduce){.loader-lab .lab-stage *{animation:none!important;transition:none!important}}
      `}</style>

      <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8 lg:py-12">
        <header className="mb-9 flex flex-col gap-5 border-b border-[#1c7658]/15 pb-8 sm:flex-row sm:items-end sm:justify-between">
          <div className="max-w-2xl">
            <div className="mb-3 inline-flex items-center gap-2 rounded-full border border-[#1c7658]/20 bg-white/70 px-3 py-1 text-[11px] font-semibold uppercase tracking-[.18em] text-[#1c7658] dark:bg-white/5 dark:text-[#9cc9ae]"><Sparkles size={13}/> NetLodge motion playground</div>
            <h1 className="font-display text-4xl font-semibold tracking-[-.055em] sm:text-5xl">A little motion.<br/><span className="text-[#1c7658] dark:text-[#9cc9ae]">A lot of personality.</span></h1>
            <p className="mt-4 max-w-xl text-sm leading-6 text-muted-foreground sm:text-base">Explore loading concepts before choosing a direction. This is a visual sandbox only — the live NetLodge loader stays exactly as it is.</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button onClick={() => setMotion((value) => !value)} className="inline-flex h-10 items-center gap-2 rounded-full border border-border bg-background px-4 text-sm font-medium hover:bg-muted" aria-pressed={!motion}>{motion ? <Pause size={15}/> : <Play size={15}/>} {motion ? "Pause previews" : "Play previews"}</button>
            <button onClick={() => { setMotion(true); setSpeed("normal"); setSelected("orbit"); }} className="inline-flex h-10 items-center gap-2 rounded-full bg-[#1c7658] px-4 text-sm font-semibold text-white hover:bg-[#155d45]"><RotateCcw size={15}/> Reset</button>
          </div>
        </header>

        <div className="mb-7 grid gap-4 rounded-2xl border border-[#1c7658]/15 bg-white/65 p-4 dark:bg-white/[.035] sm:grid-cols-[1fr_auto] sm:items-center sm:p-5">
          <div><div className="text-xs font-semibold uppercase tracking-[.16em] text-muted-foreground">Motion controls</div><p className="mt-1 text-sm text-muted-foreground">Change playback speed or pause every preview at once.</p></div>
          <div className="flex flex-wrap gap-2">
            {(["slow","normal","fast"] as const).map((value) => <button key={value} onClick={() => setSpeed(value)} aria-pressed={speed===value} className={`rounded-full px-4 py-2 text-xs font-semibold capitalize transition ${speed===value ? "bg-[#17251f] text-white dark:bg-white dark:text-[#17251f]" : "border border-border bg-background hover:bg-muted"}`}>{value}</button>)}
          </div>
        </div>

        <div className="mb-4 flex items-center justify-between gap-3"><div><h2 className="text-xl font-semibold tracking-tight">Explore the collection</h2><p className="mt-1 text-xs text-muted-foreground">22 directions · select any card to inspect it larger</p></div><span className="rounded-full bg-[#1c7658]/10 px-3 py-1 text-xs font-semibold text-[#1c7658] dark:text-[#9cc9ae]">22 concepts</span></div>

        <div className={`grid gap-4 sm:grid-cols-2 xl:grid-cols-3 ${motion ? "" : "lab-paused"} ${speed==="slow" ? "lab-slow" : speed==="fast" ? "lab-fast" : ""}`}>
          {concepts.map((item, index) => <button key={item.id} onClick={() => setSelected(item.id)} className={`lab-card group rounded-2xl p-3 text-left transition duration-200 hover:-translate-y-1 hover:shadow-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1c7658] ${selected===item.id ? "ring-2 ring-[#1c7658] ring-offset-2 ring-offset-[#f4f5ef] dark:ring-offset-[#101a17]" : ""}`} aria-pressed={selected===item.id}>
            <div className="lab-stage"><Preview id={item.id}/><span className="absolute left-3 top-3 rounded-full bg-white/75 px-2 py-1 text-[9px] font-bold uppercase tracking-[.14em] text-[#567365] dark:bg-black/20 dark:text-[#b7d3c0]">{String(index+1).padStart(2,"0")}</span><span className="absolute bottom-3 right-3 grid size-7 place-items-center rounded-full bg-white/80 text-[#1c7658] opacity-0 transition group-hover:opacity-100 dark:bg-black/30"><Maximize2 size={13}/></span></div>
            <div className="flex items-start justify-between gap-3 px-1 pb-1 pt-4"><div><div className="text-[10px] font-semibold uppercase tracking-[.14em] text-[#1c7658] dark:text-[#9cc9ae]">{item.family}</div><h3 className="mt-1 font-display text-lg font-semibold">{item.name}</h3><p className="mt-1 min-h-10 text-xs leading-5 text-muted-foreground">{item.note}</p></div>{selected===item.id && <span className="mt-1 grid size-6 shrink-0 place-items-center rounded-full bg-[#1c7658] text-white"><Check size={13}/></span>}</div>
          </button>)}
        </div>

        <section className="mt-10 overflow-hidden rounded-3xl border border-[#1c7658]/20 bg-[#14271f] text-white shadow-[0_24px_70px_-35px_rgba(10,40,28,.65)]">
          <div className="grid lg:grid-cols-[.9fr_1.1fr]">
            <div className="p-6 sm:p-8 lg:p-10">
              <div className="text-[10px] font-semibold uppercase tracking-[.2em] text-[#a5cbb3]">Selected concept</div>
              <h2 className="mt-3 font-display text-3xl font-semibold tracking-tight">{current.name}</h2>
              <p className="mt-3 max-w-md text-sm leading-6 text-white/65">{current.note}</p>
              <div className="mt-7 flex items-center gap-2 text-xs text-white/60"><Activity size={14} className="text-[#d7ad63]"/> Best suited for <strong className="text-white">{current.bestFor}</strong></div>
              <div className="mt-8 flex flex-wrap gap-2">
                <button onClick={() => setShowOverlay(true)} className="inline-flex items-center gap-2 rounded-full bg-[#d7ad63] px-4 py-2.5 text-sm font-semibold text-[#17251f] hover:bg-[#e6c17d]"><Maximize2 size={15}/> Full-screen preview</button>
                <button onClick={() => navigator.clipboard?.writeText(`NetLodge loader concept: ${current.name} — ${current.note}`)} className="inline-flex items-center gap-2 rounded-full border border-white/20 px-4 py-2.5 text-sm font-medium text-white hover:bg-white/10"><Copy size={14}/> Copy concept</button>
              </div>
            </div>
            <div className="relative grid min-h-[260px] place-items-center overflow-hidden border-t border-white/10 bg-[radial-gradient(circle_at_50%_50%,rgba(66,145,105,.24),transparent_55%),linear-gradient(135deg,#19382b,#101d18)] p-8 lg:border-l lg:border-t-0">
              <div className="absolute inset-0 opacity-20" style={{backgroundImage:"linear-gradient(rgba(255,255,255,.12) 1px,transparent 1px),linear-gradient(90deg,rgba(255,255,255,.12) 1px,transparent 1px)",backgroundSize:"32px 32px"}}/>
              <div className="relative grid h-56 w-full place-items-center rounded-2xl border border-white/10 bg-white/[.035]"><div className="scale-150"><Preview id={selected}/></div><div className="absolute bottom-4 text-[10px] font-medium uppercase tracking-[.2em] text-white/35">NetLodge · {current.family}</div></div>
            </div>
          </div>
        </section>

        <div className="mt-8 grid gap-4 md:grid-cols-3">
          <div className="rounded-2xl border border-border bg-card p-5"><Zap className="text-[#1c7658]" size={19}/><h3 className="mt-3 font-semibold">Use motion with meaning</h3><p className="mt-1 text-xs leading-5 text-muted-foreground">Match the animation to the wait: skeletons for content, progress for uploads, brand motion for transitions.</p></div>
          <div className="rounded-2xl border border-border bg-card p-5"><Activity className="text-[#1c7658]" size={19}/><h3 className="mt-3 font-semibold">Respect reduced motion</h3><p className="mt-1 text-xs leading-5 text-muted-foreground">Every concept falls back to a calm static state when the device requests reduced motion.</p></div>
          <div className="rounded-2xl border border-border bg-card p-5"><ArrowDown className="text-[#1c7658]" size={19}/><h3 className="mt-3 font-semibold">Nothing is applied yet</h3><p className="mt-1 text-xs leading-5 text-muted-foreground">Choosing a favourite here does not replace the existing production loader.</p></div>
        </div>
      </div>

      {showOverlay && <div role="dialog" aria-modal="true" aria-label={`${current.name} full-screen preview`} className="fixed inset-0 z-[100] grid place-items-center bg-[#0b1712] p-6 text-white"><button onClick={() => setShowOverlay(false)} className="absolute right-5 top-5 rounded-full border border-white/20 px-4 py-2 text-sm hover:bg-white/10">Close preview</button><div className="grid place-items-center gap-8"><div className="scale-[2.1]"><Preview id={selected}/></div><div className="text-center"><div className="text-xs uppercase tracking-[.25em] text-white/45">NetLodge loading concept</div><div className="mt-2 font-display text-3xl font-semibold">{current.name}</div><p className="mt-2 text-sm text-white/55">A concept preview only — your current loader is unchanged.</p></div></div></div>}
    </div>
  );
}
