export type UserRow = {
  id: string;
  email: string;
  display_name: string;
  locale: string;
  timezone: string;
  is_admin: boolean;
  created_at: Date;
};

export type UserOut = {
  id: string;
  email: string;
  display_name: string;
  locale: string;
  timezone: string;
  is_admin: boolean;
  created_at: string;
};

/** Pydantic serializes datetimes as `...+00:00`; keep the same wire format. */
export function toIso(value: Date | string): string {
  const date = value instanceof Date ? value : new Date(value);
  return date.toISOString().replace(/Z$/, "+00:00");
}

export function toUserOut(row: UserRow): UserOut {
  return {
    id: row.id,
    email: row.email,
    display_name: row.display_name,
    locale: row.locale,
    timezone: row.timezone,
    is_admin: row.is_admin,
    created_at: toIso(row.created_at),
  };
}
