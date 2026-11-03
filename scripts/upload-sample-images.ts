import { v2 as cloudinary } from "cloudinary";

cloudinary.config({
  cloud_name: "nesposdy",
  api_key: "638387228645682",
  api_secret: "e34foduVysmBsciL6iEgMH-9ipI",
  secure: true,
});

// Sample property/room images from Unsplash (free to use, CC0).
// These are real student-hostel / accommodation photos that work well for
// a Nigerian student housing marketplace. The URLs are public Unsplash
// direct links — Cloudinary fetches them and stores permanently in our account.
const SAMPLE_IMAGES = [
  // Property exteriors
  { url: "https://images.unsplash.com/photo-1555854877-bab0ab6cabf7?w=1600&q=80", folder: "netlodge/samples/property-exteriors", name: "modern-hostel-exterior" },
  { url: "https://images.unsplash.com/photo-1560518883-ce09059eeffa?w=1600&q=80", folder: "netlodge/samples/property-exteriors", name: "apartment-building-exterior" },
  { url: "https://images.unsplash.com/photo-1516155583979-9162cd3c6e25?w=1600&q=80", folder: "netlodge/samples/property-exteriors", name: "student-hall-exterior" },
  { url: "https://images.unsplash.com/photo-1486406146926-c627a92ad1ab?w=1600&q=80", folder: "netlodge/samples/property-exteriors", name: "residential-building-daylight" },
  // Room interiors — single rooms
  { url: "https://images.unsplash.com/photo-1505693416388-ac5ce068fe85?w=1600&q=80", folder: "netlodge/samples/room-interiors", name: "cozy-single-room-desk" },
  { url: "https://images.unsplash.com/photo-1522708323590-d24dbb6b0267?w=1600&q=80", folder: "netlodge/samples/room-interiors", name: "bed-with-window-light" },
  { url: "https://images.unsplash.com/photo-1616594039964-ae9021a400a0?w=1600&q=80", folder: "netlodge/samples/room-interiors", name: "modern-study-bedroom" },
  // Room interiors — self-contained
  { url: "https://images.unsplash.com/photo-1631049307264-da0ec9d70304?w=1600&q=80", folder: "netlodge/samples/room-interiors", name: "self-contained-studio" },
  { url: "https://images.unsplash.com/photo-1502672260266-1c1ef2d93688?w=1600&q=80", folder: "netlodge/samples/room-interiors", name: "studio-kitchenette" },
  // Shared spaces / facilities
  { url: "https://images.unsplash.com/photo-1554995207-c18c203602cb?w=1600&q=80", folder: "netlodge/samples/facilities", name: "study-room-shared" },
  { url: "https://images.unsplash.com/photo-1493809842364-78817add7ffb?w=1600&q=80", folder: "netlodge/samples/facilities", name: "common-area-lounge" },
  { url: "https://images.unsplash.com/photo-1571265994-4a0e-8c7e-1aa1c7bc4f47?w=1600&q=80", folder: "netlodge/samples/facilities", name: "shared-kitchen-modern" },
];

async function main() {
  console.log("Uploading sample images to Cloudinary...\n");
  const results: { name: string; url: string }[] = [];

  for (const img of SAMPLE_IMAGES) {
    try {
      const result = await cloudinary.uploader.upload(img.url, {
        public_id: `${img.folder}/${img.name}`,
        overwrite: true, // re-upload if already exists
        tags: ["sample", "netlodge"],
      });
      console.log(`✅ ${img.name}`);
      console.log(`   ${result.secure_url}`);
      results.push({ name: img.name, url: result.secure_url });
    } catch (e: any) {
      console.error(`❌ ${img.name}: ${e.message}`);
    }
  }

  console.log("\n=== ALL SAMPLE IMAGE URLS ===");
  console.log("Copy these URLs into your property/room image fields:\n");
  for (const r of results) {
    console.log(`${r.name}: ${r.url}`);
  }
}

main().catch(e => { console.error(e.message); process.exit(1); });
