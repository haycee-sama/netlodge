/**
 * OpenAPI generation — Zod extension side-effect.
 * ===========================================================================
 * `@asteasolutions/zod-to-openapi` augments the Zod prototype with an
 * `.openapi()` metadata method. The augmentation MUST be applied exactly
 * once before any schema is registered with the generator. The library's
 * `extendZodWithOpenApi` is idempotent (it guards on an internal symbol), so
 * importing this module from multiple places is safe — the side-effect runs
 * only once.
 *
 * This module exists as a dedicated entry point so the augmentation ordering
 * is explicit: every OpenAPI module imports it (directly or transitively),
 * guaranteeing the prototype is extended before any `.openapi()` call or
 * generator traversal.
 *
 * Server-only is NOT enforced here: the OpenAPI toolchain is a build-time
 * concern (spec generation + tests) and must not pull `server-only` into the
 * test graph. None of the modules under `src/lib/api/openapi/` import the
 * Supabase client, route handlers, or any server-only dependency — they only
 * read the shared Zod schemas from `@/lib/api/validation` (which is pure) and
 * re-declare documentation-grade schemas.
 */
import { z } from "zod";
import { extendZodWithOpenApi } from "@asteasolutions/zod-to-openapi";

extendZodWithOpenApi(z);
