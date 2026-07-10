import React from "react";

export type StatusType = "PENDING" | "ACTIVE" | "SUSPENDED" | "INACTIVE";

interface StatusBadgeProps {
  status: StatusType;
}

export function StatusBadge({ status }: StatusBadgeProps) {
  let bgClass = "";
  let textClass = "";

  switch (status) {
    case "ACTIVE":
      bgClass = "bg-success-green-bg";
      textClass = "text-success-green";
      break;
    case "PENDING":
      bgClass = "bg-warning-amber-bg";
      textClass = "text-warning-amber";
      break;
    case "SUSPENDED":
    case "INACTIVE":
      bgClass = "bg-error-red-bg";
      textClass = "text-error-red";
      break;
    default:
      bgClass = "bg-gray-100";
      textClass = "text-gray-800";
  }

  return (
    <span
      className={`inline-flex items-center px-2.5 py-1 rounded-full text-xs font-semibold tracking-wider ${bgClass} ${textClass}`}
    >
      {status}
    </span>
  );
}
