import { NextResponse } from "next/server";

export interface ApiSuccessBody<T> {
  success: true;
  data: T;
  timestamp: string;
  request_id?: string;
}

export interface ApiErrorBody {
  success: false;
  error: string;
  detail?: string;
  code?: string;
  request_id?: string;
  timestamp: string;
}

export function apiSuccess<T>(
  data: T,
  status = 200,
  options?: { requestId?: string; headers?: Record<string, string> },
) {
  const body: ApiSuccessBody<T> = {
    success: true,
    data,
    ...(options?.requestId ? { request_id: options.requestId } : {}),
    timestamp: new Date().toISOString(),
  };
  return NextResponse.json(body, {
    status,
    headers: {
      ...(options?.requestId ? { "X-Request-Id": options.requestId } : {}),
      ...(options?.headers ?? {}),
    },
  });
}

export function apiError(
  error: string,
  status = 500,
  detail?: string,
  options?: { requestId?: string; code?: string; headers?: Record<string, string> },
) {
  const body: ApiErrorBody = {
    success: false,
    error,
    ...(options?.code ? { code: options.code } : {}),
    ...(detail ? { detail } : {}),
    ...(options?.requestId ? { request_id: options.requestId } : {}),
    timestamp: new Date().toISOString(),
  };
  return NextResponse.json(body, {
    status,
    headers: {
      ...(options?.requestId ? { "X-Request-Id": options.requestId } : {}),
      ...(options?.headers ?? {}),
    },
  });
}
