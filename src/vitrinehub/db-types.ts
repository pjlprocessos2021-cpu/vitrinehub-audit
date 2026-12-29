// Shape of the VitrineHub database as described in docs/banco-referencia (0000-0005).
// The generated types only list what already exists in Lovable Cloud; until that schema is
// applied, the app reads this hand-written copy. Once the generated types carry these tables,
// `asVh` and this file can go.
import type { SupabaseClient } from "@supabase/supabase-js";

import type { Json } from "@/integrations/supabase/types";

type Table<Row, Required extends keyof Row = never> = {
  Row: Row;
  Insert: Partial<Row> & Pick<Row, Required>;
  Update: Partial<Row>;
  Relationships: [];
};

type Fn<Args, Returns> = { Args: Args; Returns: Returns };

export type VhDatabase = {
  __InternalSupabase: { PostgrestVersion: "17.2" };
  public: {
    Tables: {
      user_roles: Table<{ id: string; user_id: string; role: "platform_admin" }, "user_id" | "role">;
      establishments: Table<
        {
          id: string;
          slug: string;
          name: string;
          profile: Json;
          plan: string;
          status: string;
          sub_status: string;
          trial_end: string;
          next_due: string | null;
          subscription: Json;
          created_by: string | null;
          created_at: string;
          updated_at: string;
        },
        "slug" | "name"
      >;
      establishment_members: Table<
        {
          id: string;
          establishment_id: string;
          user_id: string | null;
          email: string;
          name: string;
          phone: string;
          role: string;
          status: string;
          created_at: string;
        },
        "establishment_id" | "email"
      >;
      establishment_data: Table<
        { establishment_id: string; collection: string; data: Json; updated_at: string },
        "establishment_id" | "collection"
      >;
      orders: Table<
        {
          id: string;
          establishment_id: string;
          code: string;
          tracking_token: string;
          status: string;
          data: Json;
          idempotency_key: string | null;
          created_at: string;
          updated_at: string;
        },
        "establishment_id" | "code" | "data"
      >;
      platform_data: Table<{ key: string; data: Json; updated_at: string }, "key">;
    };
    Views: { [_ in never]: never };
    Functions: {
      vh_bootstrap: Fn<Record<PropertyKey, never>, Json>;
      is_platform_admin: Fn<Record<PropertyKey, never>, boolean>;
      platform_admin_exists: Fn<Record<PropertyKey, never>, boolean>;
      claim_first_platform_admin: Fn<{ _user_id: string }, boolean>;
      create_establishment: Fn<{ _id: string; _name: string; _slug: string; _profile: Json; _plan: string }, string>;
      public_menu: Fn<{ _slug: string }, Json>;
      track_order: Fn<{ _token: string }, Json>;
      place_order:
        | Fn<{ _slug: string; _order: Json }, Json>
        | Fn<
            { _slug: string; _order: Json; _idempotency_key: string; _customer_id: string; _customer_email: string },
            Json
          >;
    };
    Enums: { app_role: "platform_admin" };
    CompositeTypes: { [_ in never]: never };
  };
};

export type VhClient = SupabaseClient<VhDatabase>;

// Same client, read with the reference schema types. Changes nothing at run time.
export const asVh = (client: unknown): VhClient => client as VhClient;
