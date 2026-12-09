import { NextResponse } from "next/server";

export interface ApiSuccessBody<T> {
  success: true;
  data: T;
  timestamp: string;
}

export interface ApiErrorBody {
  success: false;
  error: string;
  detail?: string;
  timestamp: string;
}

export function apiSuccess<T>(data: T, status = 200) {
  const body: ApiSuccessBody<T> = {
    success: true,
    data,
    timestamp: new Date().toISOString(),
  };
  return NextResponse.json(body, { status });
}

export function apiError(error: string, status = 500, detail?: string) {
  const body: ApiErrorBody = {
    success: false,
    error,
    ...(detail ? { detail } : {}),
    timestamp: new Date().toISOString(),
  };
  return NextResponse.json(body, { status });
}
