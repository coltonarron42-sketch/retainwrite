import { signedOut } from "@/lib/session/signedOut";

export function shouldSkipPauGradeDeliverableFetch(): boolean {
  return signedOut();
}

export function isUnauthorizedDeliverableResponse(status: number): boolean {
  return status === 401 || status === 403;
}