import "server-only";
import { deepPost, deepStatus } from "../../../server/deep-route";

export const runtime = "nodejs";
export const GET = deepStatus;
export const POST = deepPost;
export const PUT = deepPost;
