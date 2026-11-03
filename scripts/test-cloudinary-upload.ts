import { uploadToCloudinary, deleteFromCloudinary, cloudinary } from "../src/lib/cloudinary/server";

// Set env vars (these are the user's Cloudinary credentials)
process.env.CLOUDINARY_CLOUD_NAME = "nesposdy";
process.env.CLOUDINARY_API_KEY = "638387228645682";
process.env.CLOUDINARY_API_SECRET = "e34foduVysmBsciL6iEgMH-9ipI";

async function main() {
  // Re-config after setting env
  cloudinary.config({
    cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
    api_key: process.env.CLOUDINARY_API_KEY,
    api_secret: process.env.CLOUDINARY_API_SECRET,
    secure: true,
  });

  // Create a small test image (1x1 red pixel PNG)
  const PNG_1PX = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8/5+hHgAHggJ/PchI7wAAAABJRU5ErkJggg==",
    "base64",
  );

  console.log("Testing upload to Cloudinary (property-images bucket)...");
  const result = await uploadToCloudinary(
    "property-images",
    {
      name: "test-pixel.png",
      size: PNG_1PX.length,
      type: "image/png",
      buffer: PNG_1PX.buffer.slice(PNG_1PX.byteOffset, PNG_1PX.byteOffset + PNG_1PX.byteLength) as ArrayBuffer,
    },
    "test-property-id",
    "test-user-id",
  );

  if (result.error) {
    console.error("❌ Upload failed:", result.error);
    process.exit(1);
  }

  console.log("✅ Upload succeeded!");
  console.log("  publicId:", result.data!.publicId);
  console.log("  secureUrl:", result.data!.secureUrl);
  console.log("  width:", result.data!.width, "height:", result.data!.height);
  console.log("  bytes:", result.data!.bytes);

  // Clean up — delete the test image
  console.log("\nCleaning up test image...");
  const delResult = await deleteFromCloudinary(result.data!.publicId, "image");
  if (delResult.error) {
    console.error("⚠️ Delete failed (not critical):", delResult.error);
  } else {
    console.log("✅ Deleted test image");
  }
}

main().catch(e => { console.error("❌", e.message); process.exit(1); });
