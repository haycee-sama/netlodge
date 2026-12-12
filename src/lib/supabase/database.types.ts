export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "14.18"
  }
  public: {
    Tables: {
      account_deletion_requests: {
        Row: {
          cancelled_at: string | null
          cancelled_reason: string | null
          created_at: string
          id: string
          reason: string
          requested_at: string
          reviewed_at: string | null
          reviewed_by: string | null
          scheduled_deletion_at: string | null
          status: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          cancelled_at?: string | null
          cancelled_reason?: string | null
          created_at?: string
          id?: string
          reason: string
          requested_at?: string
          reviewed_at?: string | null
          reviewed_by?: string | null
          scheduled_deletion_at?: string | null
          status?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          cancelled_at?: string | null
          cancelled_reason?: string | null
          created_at?: string
          id?: string
          reason?: string
          requested_at?: string
          reviewed_at?: string | null
          reviewed_by?: string | null
          scheduled_deletion_at?: string | null
          status?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "account_deletion_requests_reviewed_by_fkey"
            columns: ["reviewed_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "account_deletion_requests_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      admin_action_approvals: {
        Row: {
          approver_user_id: string | null
          category: Database["public"]["Enums"]["admin_action_category"]
          correlation_id: string | null
          created_at: string
          decided_at: string | null
          decision: Database["public"]["Enums"]["admin_approval_decision"]
          decision_reason: string | null
          id: string
          request_payload: NonNullable<Json>
          request_reason: string
          requested_at: string
          requester_user_id: string
          resource_id: string
          resource_type: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          approver_user_id?: string | null
          category: Database["public"]["Enums"]["admin_action_category"]
          correlation_id?: string | null
          created_at?: string
          decided_at?: string | null
          decision?: Database["public"]["Enums"]["admin_approval_decision"]
          decision_reason?: string | null
          id?: string
          request_payload?: NonNullable<Json>
          request_reason: string
          requested_at?: string
          requester_user_id: string
          resource_id: string
          resource_type: string
          updated_at?: string
        }
        Update: {
          approver_user_id?: string | null
          category?: Database["public"]["Enums"]["admin_action_category"]
          correlation_id?: string | null
          created_at?: string
          decided_at?: string | null
          decision?: Database["public"]["Enums"]["admin_approval_decision"]
          decision_reason?: string | null
          id?: string
          request_payload?: NonNullable<Json>
          request_reason?: string
          requested_at?: string
          requester_user_id?: string
          resource_id?: string
          resource_type?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "admin_action_approvals_approver_user_id_fkey"
            columns: ["approver_user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "admin_action_approvals_requester_user_id_fkey"
            columns: ["requester_user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      admin_invitations: {
        Row: {
          accepted_at: string | null
          accepted_by: string | null
          correlation_id: string | null
          created_at: string
          decision_reason: string | null
          expires_at: string
          id: string
          invitation_reason: string
          invited_at: string
          invited_by: string
          invited_role_name: string
          invitee_email: string
          invitee_profile_id: string | null
          rejected_at: string | null
          rejected_by: string | null
          revoked_at: string | null
          revoked_by: string | null
          status: Database["public"]["Enums"]["admin_invitation_status"]
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          accepted_at?: string | null
          accepted_by?: string | null
          correlation_id?: string | null
          created_at?: string
          decision_reason?: string | null
          expires_at?: string
          id?: string
          invitation_reason: string
          invited_at?: string
          invited_by: string
          invited_role_name: string
          invitee_email: string
          invitee_profile_id?: string | null
          rejected_at?: string | null
          rejected_by?: string | null
          revoked_at?: string | null
          revoked_by?: string | null
          status?: Database["public"]["Enums"]["admin_invitation_status"]
          updated_at?: string
        }
        Update: {
          accepted_at?: string | null
          accepted_by?: string | null
          correlation_id?: string | null
          created_at?: string
          decision_reason?: string | null
          expires_at?: string
          id?: string
          invitation_reason?: string
          invited_at?: string
          invited_by?: string
          invited_role_name?: string
          invitee_email?: string
          invitee_profile_id?: string | null
          rejected_at?: string | null
          rejected_by?: string | null
          revoked_at?: string | null
          revoked_by?: string | null
          status?: Database["public"]["Enums"]["admin_invitation_status"]
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "admin_invitations_accepted_by_fkey"
            columns: ["accepted_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "admin_invitations_invited_by_fkey"
            columns: ["invited_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "admin_invitations_invitee_profile_id_fkey"
            columns: ["invitee_profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "admin_invitations_rejected_by_fkey"
            columns: ["rejected_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "admin_invitations_revoked_by_fkey"
            columns: ["revoked_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      agent_profiles: {
        Row: {
          agency_name: string | null
          created_at: string
          id: string
          professional_title: string | null
          updated_at: string
          user_id: string
          verification_status: Database["public"]["Enums"]["verification_status"]
          verified_at: string | null
        }
        ComputedFields: never
        Insert: {
          agency_name?: string | null
          created_at?: string
          id?: string
          professional_title?: string | null
          updated_at?: string
          user_id: string
          verification_status?: Database["public"]["Enums"]["verification_status"]
          verified_at?: string | null
        }
        Update: {
          agency_name?: string | null
          created_at?: string
          id?: string
          professional_title?: string | null
          updated_at?: string
          user_id?: string
          verification_status?: Database["public"]["Enums"]["verification_status"]
          verified_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "agent_profiles_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: true
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      audit_logs: {
        Row: {
          action: string
          actor_user_id: string | null
          correlation_id: string | null
          created_at: string
          id: string
          ip_address: unknown
          new_value: Json | null
          previous_value: Json | null
          resource_id: string | null
          resource_type: string | null
          severity: Database["public"]["Enums"]["audit_severity"]
          user_agent: string | null
        }
        ComputedFields: never
        Insert: {
          action: string
          actor_user_id?: string | null
          correlation_id?: string | null
          created_at?: string
          id?: string
          ip_address?: unknown
          new_value?: Json | null
          previous_value?: Json | null
          resource_id?: string | null
          resource_type?: string | null
          severity?: Database["public"]["Enums"]["audit_severity"]
          user_agent?: string | null
        }
        Update: {
          action?: string
          actor_user_id?: string | null
          correlation_id?: string | null
          created_at?: string
          id?: string
          ip_address?: unknown
          new_value?: Json | null
          previous_value?: Json | null
          resource_id?: string | null
          resource_type?: string | null
          severity?: Database["public"]["Enums"]["audit_severity"]
          user_agent?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "audit_logs_actor_user_id_fkey"
            columns: ["actor_user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      bank_accounts: {
        Row: {
          account_name: string
          account_number: string
          bank_code: string
          bank_name: string
          created_at: string
          id: string
          is_default: boolean
          is_verified: boolean
          updated_at: string
          user_id: string
          verification_reference: string | null
        }
        ComputedFields: never
        Insert: {
          account_name: string
          account_number: string
          bank_code: string
          bank_name: string
          created_at?: string
          id?: string
          is_default?: boolean
          is_verified?: boolean
          updated_at?: string
          user_id: string
          verification_reference?: string | null
        }
        Update: {
          account_name?: string
          account_number?: string
          bank_code?: string
          bank_name?: string
          created_at?: string
          id?: string
          is_default?: boolean
          is_verified?: boolean
          updated_at?: string
          user_id?: string
          verification_reference?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "bank_accounts_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      booking_cancellations: {
        Row: {
          booking_id: string
          cancelled_at: string
          cancelled_by: string
          id: string
          reason: string
        }
        ComputedFields: never
        Insert: {
          booking_id: string
          cancelled_at?: string
          cancelled_by: string
          id?: string
          reason: string
        }
        Update: {
          booking_id?: string
          cancelled_at?: string
          cancelled_by?: string
          id?: string
          reason?: string
        }
        Relationships: [
          {
            foreignKeyName: "booking_cancellations_booking_id_fkey"
            columns: ["booking_id"]
            isOneToOne: true
            referencedRelation: "bookings"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "booking_cancellations_cancelled_by_fkey"
            columns: ["cancelled_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      booking_checkins: {
        Row: {
          booking_id: string
          checked_in_at: string
          checked_in_by: string
          id: string
          notes: string | null
        }
        ComputedFields: never
        Insert: {
          booking_id: string
          checked_in_at?: string
          checked_in_by: string
          id?: string
          notes?: string | null
        }
        Update: {
          booking_id?: string
          checked_in_at?: string
          checked_in_by?: string
          id?: string
          notes?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "booking_checkins_booking_id_fkey"
            columns: ["booking_id"]
            isOneToOne: true
            referencedRelation: "bookings"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "booking_checkins_checked_in_by_fkey"
            columns: ["checked_in_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      booking_checkouts: {
        Row: {
          booking_id: string
          checked_out_at: string
          checked_out_by: string
          id: string
          notes: string | null
        }
        ComputedFields: never
        Insert: {
          booking_id: string
          checked_out_at?: string
          checked_out_by: string
          id?: string
          notes?: string | null
        }
        Update: {
          booking_id?: string
          checked_out_at?: string
          checked_out_by?: string
          id?: string
          notes?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "booking_checkouts_booking_id_fkey"
            columns: ["booking_id"]
            isOneToOne: true
            referencedRelation: "bookings"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "booking_checkouts_checked_out_by_fkey"
            columns: ["checked_out_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      booking_cost_breakdowns: {
        Row: {
          booking_id: string
          caution_fee_kobo: number
          created_at: string
          currency: string
          fee_rule_version: string
          finding_fee_kobo: number
          finding_fee_rate_pct: number
          id: string
          legal_fee_kobo: number
          referrer_user_id: string | null
          rent_kobo: number
          rental_period: Database["public"]["Enums"]["rental_period"]
          service_fee_kobo: number
          service_fee_rate_pct: number
          total_kobo: number
        }
        ComputedFields: never
        Insert: {
          booking_id: string
          caution_fee_kobo: number
          created_at?: string
          currency?: string
          fee_rule_version: string
          finding_fee_kobo: number
          finding_fee_rate_pct: number
          id?: string
          legal_fee_kobo: number
          referrer_user_id?: string | null
          rent_kobo: number
          rental_period: Database["public"]["Enums"]["rental_period"]
          service_fee_kobo: number
          service_fee_rate_pct: number
          total_kobo: number
        }
        Update: {
          booking_id?: string
          caution_fee_kobo?: number
          created_at?: string
          currency?: string
          fee_rule_version?: string
          finding_fee_kobo?: number
          finding_fee_rate_pct?: number
          id?: string
          legal_fee_kobo?: number
          referrer_user_id?: string | null
          rent_kobo?: number
          rental_period?: Database["public"]["Enums"]["rental_period"]
          service_fee_kobo?: number
          service_fee_rate_pct?: number
          total_kobo?: number
        }
        Relationships: [
          {
            foreignKeyName: "booking_cost_breakdowns_booking_id_fkey"
            columns: ["booking_id"]
            isOneToOne: true
            referencedRelation: "bookings"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "booking_cost_breakdowns_referrer_user_id_fkey"
            columns: ["referrer_user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      booking_financial_allocations: {
        Row: {
          allocation_snapshot: NonNullable<Json>
          booking_id: string
          caution_fee_kobo: number
          created_at: string
          currency: string
          finding_fee_kobo: number
          id: string
          legal_fee_kobo: number
          payment_attempt_id: string
          referrer_attributed: boolean
          referrer_user_id: string | null
          rent_kobo: number
          service_fee_kobo: number
          total_kobo: number
          transaction_id: string
        }
        ComputedFields: never
        Insert: {
          allocation_snapshot: NonNullable<Json>
          booking_id: string
          caution_fee_kobo: number
          created_at?: string
          currency?: string
          finding_fee_kobo: number
          id?: string
          legal_fee_kobo: number
          payment_attempt_id: string
          referrer_attributed?: boolean
          referrer_user_id?: string | null
          rent_kobo: number
          service_fee_kobo: number
          total_kobo: number
          transaction_id: string
        }
        Update: {
          allocation_snapshot?: NonNullable<Json>
          booking_id?: string
          caution_fee_kobo?: number
          created_at?: string
          currency?: string
          finding_fee_kobo?: number
          id?: string
          legal_fee_kobo?: number
          payment_attempt_id?: string
          referrer_attributed?: boolean
          referrer_user_id?: string | null
          rent_kobo?: number
          service_fee_kobo?: number
          total_kobo?: number
          transaction_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "booking_financial_allocations_booking_id_fkey"
            columns: ["booking_id"]
            isOneToOne: true
            referencedRelation: "bookings"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "booking_financial_allocations_payment_attempt_id_fkey"
            columns: ["payment_attempt_id"]
            isOneToOne: false
            referencedRelation: "payment_attempts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "booking_financial_allocations_payment_attempt_id_fkey"
            columns: ["payment_attempt_id"]
            isOneToOne: false
            referencedRelation: "v_financial_reconciliation_summary"
            referencedColumns: ["payment_attempt_id"]
          },
          {
            foreignKeyName: "booking_financial_allocations_referrer_user_id_fkey"
            columns: ["referrer_user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      booking_idempotency_keys: {
        Row: {
          booking_id: string | null
          created_at: string
          id: string
          key: string
          operation: string
          request_hash: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          booking_id?: string | null
          created_at?: string
          id?: string
          key: string
          operation: string
          request_hash: string
          user_id: string
        }
        Update: {
          booking_id?: string | null
          created_at?: string
          id?: string
          key?: string
          operation?: string
          request_hash?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "booking_idempotency_keys_booking_id_fkey"
            columns: ["booking_id"]
            isOneToOne: false
            referencedRelation: "bookings"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "booking_idempotency_keys_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      booking_items: {
        Row: {
          booking_id: string
          check_in_date_snapshot: string | null
          check_out_date_snapshot: string | null
          created_at: string
          id: string
          property_id: string
          rent_kobo_snapshot: number
          status_snapshot: Database["public"]["Enums"]["booking_status"] | null
          unit_id: string
          unit_name_snapshot: string
          unit_type_snapshot: string
        }
        ComputedFields: never
        Insert: {
          booking_id: string
          check_in_date_snapshot?: string | null
          check_out_date_snapshot?: string | null
          created_at?: string
          id?: string
          property_id: string
          rent_kobo_snapshot: number
          status_snapshot?: Database["public"]["Enums"]["booking_status"] | null
          unit_id: string
          unit_name_snapshot: string
          unit_type_snapshot: string
        }
        Update: {
          booking_id?: string
          check_in_date_snapshot?: string | null
          check_out_date_snapshot?: string | null
          created_at?: string
          id?: string
          property_id?: string
          rent_kobo_snapshot?: number
          status_snapshot?: Database["public"]["Enums"]["booking_status"] | null
          unit_id?: string
          unit_name_snapshot?: string
          unit_type_snapshot?: string
        }
        Relationships: [
          {
            foreignKeyName: "booking_items_booking_id_fkey"
            columns: ["booking_id"]
            isOneToOne: true
            referencedRelation: "bookings"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "booking_items_property_id_fkey"
            columns: ["property_id"]
            isOneToOne: false
            referencedRelation: "properties"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "booking_items_unit_id_fkey"
            columns: ["unit_id"]
            isOneToOne: false
            referencedRelation: "units"
            referencedColumns: ["id"]
          },
        ]
      }
      booking_status_history: {
        Row: {
          booking_id: string
          changed_at: string
          changed_by: string | null
          id: string
          new_status: Database["public"]["Enums"]["booking_status"]
          previous_status: Database["public"]["Enums"]["booking_status"] | null
          reason: string | null
          source: Database["public"]["Enums"]["booking_status_source"]
        }
        ComputedFields: never
        Insert: {
          booking_id: string
          changed_at?: string
          changed_by?: string | null
          id?: string
          new_status: Database["public"]["Enums"]["booking_status"]
          previous_status?: Database["public"]["Enums"]["booking_status"] | null
          reason?: string | null
          source: Database["public"]["Enums"]["booking_status_source"]
        }
        Update: {
          booking_id?: string
          changed_at?: string
          changed_by?: string | null
          id?: string
          new_status?: Database["public"]["Enums"]["booking_status"]
          previous_status?: Database["public"]["Enums"]["booking_status"] | null
          reason?: string | null
          source?: Database["public"]["Enums"]["booking_status_source"]
        }
        Relationships: [
          {
            foreignKeyName: "booking_status_history_booking_id_fkey"
            columns: ["booking_id"]
            isOneToOne: false
            referencedRelation: "bookings"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "booking_status_history_changed_by_fkey"
            columns: ["changed_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      bookings: {
        Row: {
          cancellation_reason: string | null
          cancelled_at: string | null
          cancelled_by: string | null
          cancelled_by_type:
            | Database["public"]["Enums"]["cancellation_actor_type"]
            | null
          check_in_date: string
          check_out_date: string
          created_at: string
          hold_expires_at: string | null
          id: string
          notes: string | null
          property_id: string
          reference: string
          rental_period: Database["public"]["Enums"]["rental_period"]
          status: Database["public"]["Enums"]["booking_status"]
          student_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          cancellation_reason?: string | null
          cancelled_at?: string | null
          cancelled_by?: string | null
          cancelled_by_type?:
            | Database["public"]["Enums"]["cancellation_actor_type"]
            | null
          check_in_date: string
          check_out_date: string
          created_at?: string
          hold_expires_at?: string | null
          id?: string
          notes?: string | null
          property_id: string
          reference: string
          rental_period?: Database["public"]["Enums"]["rental_period"]
          status?: Database["public"]["Enums"]["booking_status"]
          student_id: string
          updated_at?: string
        }
        Update: {
          cancellation_reason?: string | null
          cancelled_at?: string | null
          cancelled_by?: string | null
          cancelled_by_type?:
            | Database["public"]["Enums"]["cancellation_actor_type"]
            | null
          check_in_date?: string
          check_out_date?: string
          created_at?: string
          hold_expires_at?: string | null
          id?: string
          notes?: string | null
          property_id?: string
          reference?: string
          rental_period?: Database["public"]["Enums"]["rental_period"]
          status?: Database["public"]["Enums"]["booking_status"]
          student_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "bookings_cancelled_by_fkey"
            columns: ["cancelled_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bookings_property_id_fkey"
            columns: ["property_id"]
            isOneToOne: false
            referencedRelation: "properties"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bookings_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      campuses: {
        Row: {
          city_id: string | null
          id: string
          name: string
          university_id: string
        }
        ComputedFields: never
        Insert: {
          city_id?: string | null
          id?: string
          name: string
          university_id: string
        }
        Update: {
          city_id?: string | null
          id?: string
          name?: string
          university_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "campuses_city_id_fkey"
            columns: ["city_id"]
            isOneToOne: false
            referencedRelation: "cities"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "campuses_university_id_fkey"
            columns: ["university_id"]
            isOneToOne: false
            referencedRelation: "universities"
            referencedColumns: ["id"]
          },
        ]
      }
      cities: {
        Row: {
          id: string
          lga_id: string | null
          name: string
          state_id: string
        }
        ComputedFields: never
        Insert: {
          id?: string
          lga_id?: string | null
          name: string
          state_id: string
        }
        Update: {
          id?: string
          lga_id?: string | null
          name?: string
          state_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "cities_lga_id_fkey"
            columns: ["lga_id"]
            isOneToOne: false
            referencedRelation: "lgas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "cities_state_id_fkey"
            columns: ["state_id"]
            isOneToOne: false
            referencedRelation: "states"
            referencedColumns: ["id"]
          },
        ]
      }
      conversation_read_state: {
        Row: {
          conversation_id: string
          last_read_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          conversation_id: string
          last_read_at?: string
          user_id: string
        }
        Update: {
          conversation_id?: string
          last_read_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "conversation_read_state_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: false
            referencedRelation: "conversations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "conversation_read_state_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      conversations: {
        Row: {
          agent_id: string | null
          booking_id: string | null
          created_at: string
          id: string
          landlord_id: string | null
          property_id: string
          student_id: string
          subject: string
          type: Database["public"]["Enums"]["conversation_type"]
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          agent_id?: string | null
          booking_id?: string | null
          created_at?: string
          id?: string
          landlord_id?: string | null
          property_id: string
          student_id: string
          subject?: string
          type: Database["public"]["Enums"]["conversation_type"]
          updated_at?: string
        }
        Update: {
          agent_id?: string | null
          booking_id?: string | null
          created_at?: string
          id?: string
          landlord_id?: string | null
          property_id?: string
          student_id?: string
          subject?: string
          type?: Database["public"]["Enums"]["conversation_type"]
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "conversations_agent_id_fkey"
            columns: ["agent_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "conversations_booking_id_fkey"
            columns: ["booking_id"]
            isOneToOne: false
            referencedRelation: "bookings"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "conversations_landlord_id_fkey"
            columns: ["landlord_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "conversations_property_id_fkey"
            columns: ["property_id"]
            isOneToOne: false
            referencedRelation: "properties"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "conversations_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      favourites: {
        Row: {
          created_at: string
          id: string
          property_id: string
          unit_id: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          property_id: string
          unit_id?: string | null
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          property_id?: string
          unit_id?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "favourites_property_id_fkey"
            columns: ["property_id"]
            isOneToOne: false
            referencedRelation: "properties"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "favourites_unit_id_fkey"
            columns: ["unit_id"]
            isOneToOne: false
            referencedRelation: "units"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "favourites_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      financial_accounts: {
        Row: {
          code: string
          created_at: string
          description: string | null
          name: string
          type: Database["public"]["Enums"]["account_type"]
        }
        ComputedFields: never
        Insert: {
          code: string
          created_at?: string
          description?: string | null
          name: string
          type: Database["public"]["Enums"]["account_type"]
        }
        Update: {
          code?: string
          created_at?: string
          description?: string | null
          name?: string
          type?: Database["public"]["Enums"]["account_type"]
        }
        Relationships: []
      }
      financial_ledger_entries: {
        Row: {
          account_code: string
          actor_user_id: string | null
          booking_id: string | null
          created_at: string
          credit_kobo: number
          currency: string
          debit_kobo: number
          description: string | null
          effective_at: string
          entry_type: Database["public"]["Enums"]["ledger_entry_type"]
          id: string
          idempotency_key: string | null
          payment_attempt_id: string | null
          reversal_of_id: string | null
          source_id: string | null
          source_type: string
          transaction_id: string
        }
        ComputedFields: never
        Insert: {
          account_code: string
          actor_user_id?: string | null
          booking_id?: string | null
          created_at?: string
          credit_kobo?: number
          currency?: string
          debit_kobo?: number
          description?: string | null
          effective_at?: string
          entry_type: Database["public"]["Enums"]["ledger_entry_type"]
          id?: string
          idempotency_key?: string | null
          payment_attempt_id?: string | null
          reversal_of_id?: string | null
          source_id?: string | null
          source_type: string
          transaction_id: string
        }
        Update: {
          account_code?: string
          actor_user_id?: string | null
          booking_id?: string | null
          created_at?: string
          credit_kobo?: number
          currency?: string
          debit_kobo?: number
          description?: string | null
          effective_at?: string
          entry_type?: Database["public"]["Enums"]["ledger_entry_type"]
          id?: string
          idempotency_key?: string | null
          payment_attempt_id?: string | null
          reversal_of_id?: string | null
          source_id?: string | null
          source_type?: string
          transaction_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "financial_ledger_entries_account_code_fkey"
            columns: ["account_code"]
            isOneToOne: false
            referencedRelation: "financial_accounts"
            referencedColumns: ["code"]
          },
          {
            foreignKeyName: "financial_ledger_entries_actor_user_id_fkey"
            columns: ["actor_user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "financial_ledger_entries_booking_id_fkey"
            columns: ["booking_id"]
            isOneToOne: false
            referencedRelation: "bookings"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "financial_ledger_entries_payment_attempt_id_fkey"
            columns: ["payment_attempt_id"]
            isOneToOne: false
            referencedRelation: "payment_attempts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "financial_ledger_entries_payment_attempt_id_fkey"
            columns: ["payment_attempt_id"]
            isOneToOne: false
            referencedRelation: "v_financial_reconciliation_summary"
            referencedColumns: ["payment_attempt_id"]
          },
          {
            foreignKeyName: "financial_ledger_entries_reversal_of_id_fkey"
            columns: ["reversal_of_id"]
            isOneToOne: false
            referencedRelation: "financial_ledger_entries"
            referencedColumns: ["id"]
          },
        ]
      }
      inspection_checklist_items: {
        Row: {
          area: string
          condition: string
          created_at: string
          created_by_profile_id: string
          id: string
          inspection_id: string
          item: string
          notes: string | null
        }
        ComputedFields: never
        Insert: {
          area: string
          condition: string
          created_at?: string
          created_by_profile_id: string
          id?: string
          inspection_id: string
          item: string
          notes?: string | null
        }
        Update: {
          area?: string
          condition?: string
          created_at?: string
          created_by_profile_id?: string
          id?: string
          inspection_id?: string
          item?: string
          notes?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "inspection_checklist_items_created_by_profile_id_fkey"
            columns: ["created_by_profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inspection_checklist_items_inspection_id_fkey"
            columns: ["inspection_id"]
            isOneToOne: false
            referencedRelation: "property_inspections"
            referencedColumns: ["id"]
          },
        ]
      }
      landlord_profiles: {
        Row: {
          company_name: string | null
          created_at: string
          id: string
          payouts_enabled: boolean
          updated_at: string
          user_id: string
          verification_status: Database["public"]["Enums"]["verification_status"]
          verified_at: string | null
        }
        ComputedFields: never
        Insert: {
          company_name?: string | null
          created_at?: string
          id?: string
          payouts_enabled?: boolean
          updated_at?: string
          user_id: string
          verification_status?: Database["public"]["Enums"]["verification_status"]
          verified_at?: string | null
        }
        Update: {
          company_name?: string | null
          created_at?: string
          id?: string
          payouts_enabled?: boolean
          updated_at?: string
          user_id?: string
          verification_status?: Database["public"]["Enums"]["verification_status"]
          verified_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "landlord_profiles_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: true
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      lgas: {
        Row: {
          id: string
          name: string
          state_id: string
        }
        ComputedFields: never
        Insert: {
          id?: string
          name: string
          state_id: string
        }
        Update: {
          id?: string
          name?: string
          state_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "lgas_state_id_fkey"
            columns: ["state_id"]
            isOneToOne: false
            referencedRelation: "states"
            referencedColumns: ["id"]
          },
        ]
      }
      maintenance_assignments: {
        Row: {
          assigned_agent_profile_id: string
          assigned_at: string
          assigned_by_profile_id: string
          assignment_note: string | null
          id: string
          request_id: string
          unassigned_at: string | null
        }
        ComputedFields: never
        Insert: {
          assigned_agent_profile_id: string
          assigned_at?: string
          assigned_by_profile_id: string
          assignment_note?: string | null
          id?: string
          request_id: string
          unassigned_at?: string | null
        }
        Update: {
          assigned_agent_profile_id?: string
          assigned_at?: string
          assigned_by_profile_id?: string
          assignment_note?: string | null
          id?: string
          request_id?: string
          unassigned_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "maintenance_assignments_assigned_agent_profile_id_fkey"
            columns: ["assigned_agent_profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "maintenance_assignments_assigned_by_profile_id_fkey"
            columns: ["assigned_by_profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "maintenance_assignments_request_id_fkey"
            columns: ["request_id"]
            isOneToOne: false
            referencedRelation: "maintenance_requests"
            referencedColumns: ["id"]
          },
        ]
      }
      maintenance_attachments: {
        Row: {
          cloudinary_public_id: string
          content_type: string
          created_at: string
          id: string
          original_filename: string
          request_id: string
          resource_type: string
          size_bytes: number
          uploaded_by_profile_id: string
        }
        ComputedFields: never
        Insert: {
          cloudinary_public_id: string
          content_type: string
          created_at?: string
          id?: string
          original_filename: string
          request_id: string
          resource_type?: string
          size_bytes: number
          uploaded_by_profile_id: string
        }
        Update: {
          cloudinary_public_id?: string
          content_type?: string
          created_at?: string
          id?: string
          original_filename?: string
          request_id?: string
          resource_type?: string
          size_bytes?: number
          uploaded_by_profile_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "maintenance_attachments_request_id_fkey"
            columns: ["request_id"]
            isOneToOne: false
            referencedRelation: "maintenance_requests"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "maintenance_attachments_uploaded_by_profile_id_fkey"
            columns: ["uploaded_by_profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      maintenance_requests: {
        Row: {
          booking_id: string | null
          category: string
          created_at: string
          created_by: string
          description: string
          id: string
          priority: string
          property_id: string
          requested_access_end: string | null
          requested_access_start: string | null
          requester_profile_id: string
          status: string
          title: string
          unit_id: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          booking_id?: string | null
          category: string
          created_at?: string
          created_by: string
          description: string
          id?: string
          priority?: string
          property_id: string
          requested_access_end?: string | null
          requested_access_start?: string | null
          requester_profile_id: string
          status?: string
          title: string
          unit_id?: string | null
          updated_at?: string
        }
        Update: {
          booking_id?: string | null
          category?: string
          created_at?: string
          created_by?: string
          description?: string
          id?: string
          priority?: string
          property_id?: string
          requested_access_end?: string | null
          requested_access_start?: string | null
          requester_profile_id?: string
          status?: string
          title?: string
          unit_id?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "maintenance_request_unit_property_fk"
            columns: ["unit_id", "property_id"]
            isOneToOne: false
            referencedRelation: "units"
            referencedColumns: ["id", "property_id"]
          },
          {
            foreignKeyName: "maintenance_requests_booking_id_fkey"
            columns: ["booking_id"]
            isOneToOne: false
            referencedRelation: "bookings"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "maintenance_requests_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "maintenance_requests_property_id_fkey"
            columns: ["property_id"]
            isOneToOne: false
            referencedRelation: "properties"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "maintenance_requests_requester_profile_id_fkey"
            columns: ["requester_profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "maintenance_requests_unit_id_fkey"
            columns: ["unit_id"]
            isOneToOne: false
            referencedRelation: "units"
            referencedColumns: ["id"]
          },
        ]
      }
      maintenance_work_updates: {
        Row: {
          actor_profile_id: string
          created_at: string
          id: string
          message: string
          request_id: string
          update_type: string
          visibility: string
        }
        ComputedFields: never
        Insert: {
          actor_profile_id: string
          created_at?: string
          id?: string
          message: string
          request_id: string
          update_type: string
          visibility?: string
        }
        Update: {
          actor_profile_id?: string
          created_at?: string
          id?: string
          message?: string
          request_id?: string
          update_type?: string
          visibility?: string
        }
        Relationships: [
          {
            foreignKeyName: "maintenance_work_updates_actor_profile_id_fkey"
            columns: ["actor_profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "maintenance_work_updates_request_id_fkey"
            columns: ["request_id"]
            isOneToOne: false
            referencedRelation: "maintenance_requests"
            referencedColumns: ["id"]
          },
        ]
      }
      message_attachments: {
        Row: {
          content_type: string
          created_at: string
          file_name: string
          file_size: number
          id: string
          message_id: string
          storage_path: string
          uploaded_by: string
        }
        ComputedFields: never
        Insert: {
          content_type: string
          created_at?: string
          file_name: string
          file_size: number
          id?: string
          message_id: string
          storage_path: string
          uploaded_by: string
        }
        Update: {
          content_type?: string
          created_at?: string
          file_name?: string
          file_size?: number
          id?: string
          message_id?: string
          storage_path?: string
          uploaded_by?: string
        }
        Relationships: [
          {
            foreignKeyName: "message_attachments_message_id_fkey"
            columns: ["message_id"]
            isOneToOne: false
            referencedRelation: "messages"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "message_attachments_uploaded_by_fkey"
            columns: ["uploaded_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      message_reports: {
        Row: {
          created_at: string
          id: string
          message_id: string
          reason: string
          reporter_id: string
          reviewed_at: string | null
          reviewed_by: string | null
          status: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          message_id: string
          reason: string
          reporter_id: string
          reviewed_at?: string | null
          reviewed_by?: string | null
          status?: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          id?: string
          message_id?: string
          reason?: string
          reporter_id?: string
          reviewed_at?: string | null
          reviewed_by?: string | null
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "message_reports_message_id_fkey"
            columns: ["message_id"]
            isOneToOne: false
            referencedRelation: "messages"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "message_reports_reporter_id_fkey"
            columns: ["reporter_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "message_reports_reviewed_by_fkey"
            columns: ["reviewed_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      messages: {
        Row: {
          body: string
          conversation_id: string
          created_at: string
          id: string
          sender_id: string
          status: Database["public"]["Enums"]["message_status"]
        }
        ComputedFields: never
        Insert: {
          body: string
          conversation_id: string
          created_at?: string
          id?: string
          sender_id: string
          status?: Database["public"]["Enums"]["message_status"]
        }
        Update: {
          body?: string
          conversation_id?: string
          created_at?: string
          id?: string
          sender_id?: string
          status?: Database["public"]["Enums"]["message_status"]
        }
        Relationships: [
          {
            foreignKeyName: "messages_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: false
            referencedRelation: "conversations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "messages_sender_id_fkey"
            columns: ["sender_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      neighbourhoods: {
        Row: {
          city_id: string
          id: string
          name: string
        }
        ComputedFields: never
        Insert: {
          city_id: string
          id?: string
          name: string
        }
        Update: {
          city_id?: string
          id?: string
          name?: string
        }
        Relationships: [
          {
            foreignKeyName: "neighbourhoods_city_id_fkey"
            columns: ["city_id"]
            isOneToOne: false
            referencedRelation: "cities"
            referencedColumns: ["id"]
          },
        ]
      }
      notification_outbox: {
        Row: {
          attempts: number
          created_at: string
          delivered_at: string | null
          error_message: string | null
          event_type: string
          id: string
          last_attempt_at: string | null
          next_retry_at: string | null
          payload: NonNullable<Json>
          processing_lease_expires_at: string | null
          recipient_id: string
          resource_id: string
          resource_type: string
          status: Database["public"]["Enums"]["outbox_status"]
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          attempts?: number
          created_at?: string
          delivered_at?: string | null
          error_message?: string | null
          event_type: string
          id?: string
          last_attempt_at?: string | null
          next_retry_at?: string | null
          payload: NonNullable<Json>
          processing_lease_expires_at?: string | null
          recipient_id: string
          resource_id: string
          resource_type: string
          status?: Database["public"]["Enums"]["outbox_status"]
          updated_at?: string
        }
        Update: {
          attempts?: number
          created_at?: string
          delivered_at?: string | null
          error_message?: string | null
          event_type?: string
          id?: string
          last_attempt_at?: string | null
          next_retry_at?: string | null
          payload?: NonNullable<Json>
          processing_lease_expires_at?: string | null
          recipient_id?: string
          resource_id?: string
          resource_type?: string
          status?: Database["public"]["Enums"]["outbox_status"]
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "notification_outbox_recipient_id_fkey"
            columns: ["recipient_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      notification_preferences: {
        Row: {
          created_at: string
          email_enabled: boolean
          id: string
          prefs: NonNullable<Json>
          push_enabled: boolean
          sms_enabled: boolean
          sms_consent_at: string | null
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          email_enabled?: boolean
          id?: string
          prefs?: NonNullable<Json>
          push_enabled?: boolean
          sms_enabled?: boolean
          sms_consent_at?: string | null
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          email_enabled?: boolean
          id?: string
          prefs?: NonNullable<Json>
          push_enabled?: boolean
          sms_enabled?: boolean
          sms_consent_at?: string | null
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "notification_preferences_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: true
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      notification_templates: {
        Row: {
          body_template: string
          channel: string
          code: string
          created_at: string
          id: string
          is_active: boolean
          subject: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          body_template: string
          channel: string
          code: string
          created_at?: string
          id?: string
          is_active?: boolean
          subject?: string | null
          updated_at?: string
        }
        Update: {
          body_template?: string
          channel?: string
          code?: string
          created_at?: string
          id?: string
          is_active?: boolean
          subject?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      notifications: {
        Row: {
          body: string | null
          created_at: string
          data: Json | null
          id: string
          read_at: string | null
          title: string | null
          type: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          body?: string | null
          created_at?: string
          data?: Json | null
          id?: string
          read_at?: string | null
          title?: string | null
          type: string
          user_id: string
        }
        Update: {
          body?: string | null
          created_at?: string
          data?: Json | null
          id?: string
          read_at?: string | null
          title?: string | null
          type?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "notifications_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      payment_attempts: {
        Row: {
          amount_kobo: number
          booking_id: string
          created_at: string
          currency: string
          failure_reason: string | null
          id: string
          paystack_access_code: string | null
          paystack_authorization_url: string | null
          provider_response: Json | null
          provider_tx_ref: string | null
          provider_verified_at: string | null
          reconciliation_notes: string | null
          reconciliation_status: Database["public"]["Enums"]["reconciliation_status"]
          reference: string
          status: Database["public"]["Enums"]["payment_status"]
          student_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          amount_kobo: number
          booking_id: string
          created_at?: string
          currency?: string
          failure_reason?: string | null
          id?: string
          paystack_access_code?: string | null
          paystack_authorization_url?: string | null
          provider_response?: Json | null
          provider_tx_ref?: never
          provider_verified_at?: string | null
          reconciliation_notes?: string | null
          reconciliation_status?: Database["public"]["Enums"]["reconciliation_status"]
          reference: string
          status?: Database["public"]["Enums"]["payment_status"]
          student_id: string
          updated_at?: string
        }
        Update: {
          amount_kobo?: number
          booking_id?: string
          created_at?: string
          currency?: string
          failure_reason?: string | null
          id?: string
          paystack_access_code?: string | null
          paystack_authorization_url?: string | null
          provider_response?: Json | null
          provider_tx_ref?: never
          provider_verified_at?: string | null
          reconciliation_notes?: string | null
          reconciliation_status?: Database["public"]["Enums"]["reconciliation_status"]
          reference?: string
          status?: Database["public"]["Enums"]["payment_status"]
          student_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "payment_attempts_booking_id_fkey"
            columns: ["booking_id"]
            isOneToOne: false
            referencedRelation: "bookings"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payment_attempts_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      payment_methods: {
        Row: {
          card_type: string | null
          created_at: string
          expiry_month: number | null
          expiry_year: number | null
          id: string
          is_default: boolean
          last4: string | null
          provider: string
          provider_token: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          card_type?: string | null
          created_at?: string
          expiry_month?: number | null
          expiry_year?: number | null
          id?: string
          is_default?: boolean
          last4?: string | null
          provider?: string
          provider_token: string
          updated_at?: string
          user_id: string
        }
        Update: {
          card_type?: string | null
          created_at?: string
          expiry_month?: number | null
          expiry_year?: number | null
          id?: string
          is_default?: boolean
          last4?: string | null
          provider?: string
          provider_token?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "payment_methods_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      payout_requests: {
        Row: {
          amount_kobo: number
          bank_account_ref: string | null
          cancellation_reason: string | null
          created_at: string
          currency: string
          executed_at: string | null
          executed_by: string | null
          id: string
          ledger_transaction_id: string | null
          notes: string | null
          party_type: Database["public"]["Enums"]["payout_party_type"]
          rejection_reason: string | null
          request_user_id: string
          requested_at: string
          reviewed_at: string | null
          reviewed_by: string | null
          status: Database["public"]["Enums"]["payout_status"]
          transfer_code: string | null
          transfer_error: string | null
          transfer_reference: string | null
          transfer_status: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          amount_kobo: number
          bank_account_ref?: string | null
          cancellation_reason?: string | null
          created_at?: string
          currency?: string
          executed_at?: string | null
          executed_by?: string | null
          id?: string
          ledger_transaction_id?: string | null
          notes?: string | null
          party_type: Database["public"]["Enums"]["payout_party_type"]
          rejection_reason?: string | null
          request_user_id: string
          requested_at?: string
          reviewed_at?: string | null
          reviewed_by?: string | null
          status?: Database["public"]["Enums"]["payout_status"]
          transfer_code?: string | null
          transfer_error?: string | null
          transfer_reference?: string | null
          transfer_status?: string
          updated_at?: string
        }
        Update: {
          amount_kobo?: number
          bank_account_ref?: string | null
          cancellation_reason?: string | null
          created_at?: string
          currency?: string
          executed_at?: string | null
          executed_by?: string | null
          id?: string
          ledger_transaction_id?: string | null
          notes?: string | null
          party_type?: Database["public"]["Enums"]["payout_party_type"]
          rejection_reason?: string | null
          request_user_id?: string
          requested_at?: string
          reviewed_at?: string | null
          reviewed_by?: string | null
          status?: Database["public"]["Enums"]["payout_status"]
          transfer_code?: string | null
          transfer_error?: string | null
          transfer_reference?: string | null
          transfer_status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "payout_requests_request_user_id_fkey"
            columns: ["request_user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payout_requests_reviewed_by_fkey"
            columns: ["reviewed_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payout_requests_executed_by_fkey"
            columns: ["executed_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      payout_transfer_attempts: {
        Row: {
          amount_kobo: number
          attempt_number: number
          created_at: string
          currency: string
          failure_reason: string | null
          id: string
          payout_id: string
          provider_response: Json | null
          recipient_code: string
          reference: string
          requested_by: string
          status: string
          transfer_code: string | null
          updated_at: string
        }
        Insert: {
          amount_kobo: number
          attempt_number: number
          created_at?: string
          currency?: string
          failure_reason?: string | null
          id?: string
          payout_id: string
          provider_response?: Json | null
          recipient_code: string
          reference: string
          requested_by: string
          status?: string
          transfer_code?: string | null
          updated_at?: string
        }
        Update: {
          amount_kobo?: number
          attempt_number?: number
          created_at?: string
          currency?: string
          failure_reason?: string | null
          id?: string
          payout_id?: string
          provider_response?: Json | null
          recipient_code?: string
          reference?: string
          requested_by?: string
          status?: string
          transfer_code?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "payout_transfer_attempts_payout_id_fkey"
            columns: ["payout_id"]
            isOneToOne: false
            referencedRelation: "payout_requests"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payout_transfer_attempts_requested_by_fkey"
            columns: ["requested_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      permissions: {
        Row: {
          category: string
          code: string
          created_at: string
          description: string | null
          id: string
        }
        ComputedFields: never
        Insert: {
          category: string
          code: string
          created_at?: string
          description?: string | null
          id?: string
        }
        Update: {
          category?: string
          code?: string
          created_at?: string
          description?: string | null
          id?: string
        }
        Relationships: []
      }
      platform_config_definitions: {
        Row: {
          can_edit_in_production: boolean
          category: Database["public"]["Enums"]["config_category"]
          created_at: string
          default_value: NonNullable<Json>
          description: string
          key: string
          requires_approval: boolean
          requires_effective_date: boolean
          unit: string | null
          validation_rules: NonNullable<Json>
          value_type: Database["public"]["Enums"]["config_value_type"]
        }
        ComputedFields: never
        Insert: {
          can_edit_in_production?: boolean
          category: Database["public"]["Enums"]["config_category"]
          created_at?: string
          default_value: NonNullable<Json>
          description: string
          key: string
          requires_approval?: boolean
          requires_effective_date?: boolean
          unit?: string | null
          validation_rules?: NonNullable<Json>
          value_type: Database["public"]["Enums"]["config_value_type"]
        }
        Update: {
          can_edit_in_production?: boolean
          category?: Database["public"]["Enums"]["config_category"]
          created_at?: string
          default_value?: NonNullable<Json>
          description?: string
          key?: string
          requires_approval?: boolean
          requires_effective_date?: boolean
          unit?: string | null
          validation_rules?: NonNullable<Json>
          value_type?: Database["public"]["Enums"]["config_value_type"]
        }
        Relationships: []
      }
      platform_config_versions: {
        Row: {
          approved_at: string | null
          approved_by: string | null
          change_reason: string
          config_key: string
          created_at: string
          created_by: string
          effective_from: string
          effective_to: string | null
          id: string
          rejected_at: string | null
          rejected_by: string | null
          rejection_reason: string | null
          status: Database["public"]["Enums"]["config_status"]
          submitted_at: string | null
          updated_at: string
          value: NonNullable<Json>
          version_number: number
        }
        ComputedFields: never
        Insert: {
          approved_at?: string | null
          approved_by?: string | null
          change_reason: string
          config_key: string
          created_at?: string
          created_by: string
          effective_from?: string
          effective_to?: string | null
          id?: string
          rejected_at?: string | null
          rejected_by?: string | null
          rejection_reason?: string | null
          status?: Database["public"]["Enums"]["config_status"]
          submitted_at?: string | null
          updated_at?: string
          value: NonNullable<Json>
          version_number: number
        }
        Update: {
          approved_at?: string | null
          approved_by?: string | null
          change_reason?: string
          config_key?: string
          created_at?: string
          created_by?: string
          effective_from?: string
          effective_to?: string | null
          id?: string
          rejected_at?: string | null
          rejected_by?: string | null
          rejection_reason?: string | null
          status?: Database["public"]["Enums"]["config_status"]
          submitted_at?: string | null
          updated_at?: string
          value?: NonNullable<Json>
          version_number?: number
        }
        Relationships: [
          {
            foreignKeyName: "platform_config_versions_approved_by_fkey"
            columns: ["approved_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "platform_config_versions_config_key_fkey"
            columns: ["config_key"]
            isOneToOne: false
            referencedRelation: "platform_config_definitions"
            referencedColumns: ["key"]
          },
          {
            foreignKeyName: "platform_config_versions_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "platform_config_versions_rejected_by_fkey"
            columns: ["rejected_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      profiles: {
        Row: {
          account_status: Database["public"]["Enums"]["account_status"]
          auth_user_id: string
          avatar_url: string | null
          created_at: string
          email: string
          email_verified_at: string | null
          first_name: string | null
          id: string
          last_name: string | null
          phone: string | null
          phone_verified_at: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          account_status?: Database["public"]["Enums"]["account_status"]
          auth_user_id: string
          avatar_url?: string | null
          created_at?: string
          email: string
          email_verified_at?: string | null
          first_name?: string | null
          id?: string
          last_name?: string | null
          phone?: string | null
          phone_verified_at?: string | null
          updated_at?: string
        }
        Update: {
          account_status?: Database["public"]["Enums"]["account_status"]
          auth_user_id?: string
          avatar_url?: string | null
          created_at?: string
          email?: string
          email_verified_at?: string | null
          first_name?: string | null
          id?: string
          last_name?: string | null
          phone?: string | null
          phone_verified_at?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      property_promotions: {
        Row: {
          id: string
          property_id: string
          placement: string
          status: string
          priority: number
          starts_at: string
          ends_at: string
          created_by: string | null
          approved_by: string | null
          approved_at: string | null
          created_at: string
          updated_at: string
        }
        Insert: {
          id?: string
          property_id: string
          placement?: string
          status?: string
          priority?: number
          starts_at?: string
          ends_at: string
          created_by?: string | null
          approved_by?: string | null
          approved_at?: string | null
          created_at?: string
          updated_at?: string
        }
        Update: {
          id?: string
          property_id?: string
          placement?: string
          status?: string
          priority?: number
          starts_at?: string
          ends_at?: string
          created_by?: string | null
          approved_by?: string | null
          approved_at?: string | null
          created_at?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "property_promotions_property_id_fkey"
            columns: ["property_id"]
            isOneToOne: false
            referencedRelation: "properties"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "property_promotions_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "property_promotions_approved_by_fkey"
            columns: ["approved_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      properties: {
        Row: {
          address: string | null
          city_id: string | null
          contact_phone: string | null
          created_at: string
          description: string | null
          house_rules: string | null
          id: string
          lat: number | null
          lng: number | null
          name: string
          neighbourhood_id: string | null
          property_type: Database["public"]["Enums"]["property_type"]
          published_at: string | null
          slug: string | null
          state_id: string | null
          status: Database["public"]["Enums"]["property_status"]
          university_id: string | null
          updated_at: string
          verification_status: string | null
        }
        ComputedFields: never
        Insert: {
          address?: string | null
          city_id?: string | null
          contact_phone?: string | null
          created_at?: string
          description?: string | null
          house_rules?: string | null
          id?: string
          lat?: number | null
          lng?: number | null
          name: string
          neighbourhood_id?: string | null
          property_type: Database["public"]["Enums"]["property_type"]
          published_at?: string | null
          slug?: string | null
          state_id?: string | null
          status?: Database["public"]["Enums"]["property_status"]
          university_id?: string | null
          updated_at?: string
          verification_status?: string | null
        }
        Update: {
          address?: string | null
          city_id?: string | null
          contact_phone?: string | null
          created_at?: string
          description?: string | null
          house_rules?: string | null
          id?: string
          lat?: number | null
          lng?: number | null
          name?: string
          neighbourhood_id?: string | null
          property_type?: Database["public"]["Enums"]["property_type"]
          published_at?: string | null
          slug?: string | null
          state_id?: string | null
          status?: Database["public"]["Enums"]["property_status"]
          university_id?: string | null
          updated_at?: string
          verification_status?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "properties_city_id_fkey"
            columns: ["city_id"]
            isOneToOne: false
            referencedRelation: "cities"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "properties_neighbourhood_id_fkey"
            columns: ["neighbourhood_id"]
            isOneToOne: false
            referencedRelation: "neighbourhoods"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "properties_state_id_fkey"
            columns: ["state_id"]
            isOneToOne: false
            referencedRelation: "states"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "properties_university_id_fkey"
            columns: ["university_id"]
            isOneToOne: false
            referencedRelation: "universities"
            referencedColumns: ["id"]
          },
        ]
      }
      property_agent_assignment_permissions: {
        Row: {
          assignment_id: string
          created_at: string
          granted_by: string
          id: string
          permission_id: string
          revoked_at: string | null
          revoked_by: string | null
        }
        ComputedFields: never
        Insert: {
          assignment_id: string
          created_at?: string
          granted_by: string
          id?: string
          permission_id: string
          revoked_at?: string | null
          revoked_by?: string | null
        }
        Update: {
          assignment_id?: string
          created_at?: string
          granted_by?: string
          id?: string
          permission_id?: string
          revoked_at?: string | null
          revoked_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "property_agent_assignment_permissions_assignment_id_fkey"
            columns: ["assignment_id"]
            isOneToOne: false
            referencedRelation: "property_agent_assignments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "property_agent_assignment_permissions_granted_by_fkey"
            columns: ["granted_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "property_agent_assignment_permissions_permission_id_fkey"
            columns: ["permission_id"]
            isOneToOne: false
            referencedRelation: "permissions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "property_agent_assignment_permissions_revoked_by_fkey"
            columns: ["revoked_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      property_agent_assignments: {
        Row: {
          agent_user_id: string
          approved_at: string | null
          approved_by: string | null
          created_at: string
          expires_at: string | null
          id: string
          landlord_user_id: string
          property_id: string
          rejection_reason: string | null
          revoked_at: string | null
          revoked_by: string | null
          scope: Database["public"]["Enums"]["assignment_scope"]
          starts_at: string
          status: Database["public"]["Enums"]["assignment_status"]
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          agent_user_id: string
          approved_at?: string | null
          approved_by?: string | null
          created_at?: string
          expires_at?: string | null
          id?: string
          landlord_user_id: string
          property_id: string
          rejection_reason?: string | null
          revoked_at?: string | null
          revoked_by?: string | null
          scope?: Database["public"]["Enums"]["assignment_scope"]
          starts_at?: string
          status?: Database["public"]["Enums"]["assignment_status"]
          updated_at?: string
        }
        Update: {
          agent_user_id?: string
          approved_at?: string | null
          approved_by?: string | null
          created_at?: string
          expires_at?: string | null
          id?: string
          landlord_user_id?: string
          property_id?: string
          rejection_reason?: string | null
          revoked_at?: string | null
          revoked_by?: string | null
          scope?: Database["public"]["Enums"]["assignment_scope"]
          starts_at?: string
          status?: Database["public"]["Enums"]["assignment_status"]
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "property_agent_assignments_agent_user_id_fkey"
            columns: ["agent_user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "property_agent_assignments_approved_by_fkey"
            columns: ["approved_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "property_agent_assignments_landlord_user_id_fkey"
            columns: ["landlord_user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "property_agent_assignments_property_id_fkey"
            columns: ["property_id"]
            isOneToOne: false
            referencedRelation: "properties"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "property_agent_assignments_revoked_by_fkey"
            columns: ["revoked_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      property_documents: {
        Row: {
          created_at: string
          document_type: Database["public"]["Enums"]["property_document_type"]
          id: string
          property_id: string
          storage_path: string
          uploaded_by: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          document_type: Database["public"]["Enums"]["property_document_type"]
          id?: string
          property_id: string
          storage_path: string
          uploaded_by: string
        }
        Update: {
          created_at?: string
          document_type?: Database["public"]["Enums"]["property_document_type"]
          id?: string
          property_id?: string
          storage_path?: string
          uploaded_by?: string
        }
        Relationships: [
          {
            foreignKeyName: "property_documents_property_id_fkey"
            columns: ["property_id"]
            isOneToOne: false
            referencedRelation: "properties"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "property_documents_uploaded_by_fkey"
            columns: ["uploaded_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      property_facilities: {
        Row: {
          facility: string
          property_id: string
        }
        ComputedFields: never
        Insert: {
          facility: string
          property_id: string
        }
        Update: {
          facility?: string
          property_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "property_facilities_property_id_fkey"
            columns: ["property_id"]
            isOneToOne: false
            referencedRelation: "properties"
            referencedColumns: ["id"]
          },
        ]
      }
      property_images: {
        Row: {
          bytes: number | null
          cloudinary_asset_id: string | null
          cloudinary_public_id: string | null
          created_at: string
          deletion_status: Database["public"]["Enums"]["media_deletion_status"]
          display_order: number
          format: string | null
          height: number | null
          id: string
          is_cover: boolean
          media_type: Database["public"]["Enums"]["media_type"]
          property_id: string
          storage_path: string | null
          uploaded_by: string | null
          width: number | null
        }
        ComputedFields: never
        Insert: {
          bytes?: number | null
          cloudinary_asset_id?: string | null
          cloudinary_public_id?: string | null
          created_at?: string
          deletion_status?: Database["public"]["Enums"]["media_deletion_status"]
          display_order?: number
          format?: string | null
          height?: number | null
          id?: string
          is_cover?: boolean
          media_type?: Database["public"]["Enums"]["media_type"]
          property_id: string
          storage_path?: string | null
          uploaded_by?: string | null
          width?: number | null
        }
        Update: {
          bytes?: number | null
          cloudinary_asset_id?: string | null
          cloudinary_public_id?: string | null
          created_at?: string
          deletion_status?: Database["public"]["Enums"]["media_deletion_status"]
          display_order?: number
          format?: string | null
          height?: number | null
          id?: string
          is_cover?: boolean
          media_type?: Database["public"]["Enums"]["media_type"]
          property_id?: string
          storage_path?: string | null
          uploaded_by?: string | null
          width?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "property_images_property_id_fkey"
            columns: ["property_id"]
            isOneToOne: false
            referencedRelation: "properties"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "property_images_uploaded_by_fkey"
            columns: ["uploaded_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      property_inspections: {
        Row: {
          assigned_agent_profile_id: string | null
          completed_at: string | null
          created_at: string
          created_by_profile_id: string
          id: string
          inspection_type: string
          instructions: string | null
          outcome: string | null
          property_id: string
          scheduled_at: string
          status: string
          title: string
          unit_id: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          assigned_agent_profile_id?: string | null
          completed_at?: string | null
          created_at?: string
          created_by_profile_id: string
          id?: string
          inspection_type: string
          instructions?: string | null
          outcome?: string | null
          property_id: string
          scheduled_at: string
          status?: string
          title: string
          unit_id?: string | null
          updated_at?: string
        }
        Update: {
          assigned_agent_profile_id?: string | null
          completed_at?: string | null
          created_at?: string
          created_by_profile_id?: string
          id?: string
          inspection_type?: string
          instructions?: string | null
          outcome?: string | null
          property_id?: string
          scheduled_at?: string
          status?: string
          title?: string
          unit_id?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "property_inspection_unit_property_fk"
            columns: ["unit_id", "property_id"]
            isOneToOne: false
            referencedRelation: "units"
            referencedColumns: ["id", "property_id"]
          },
          {
            foreignKeyName: "property_inspections_assigned_agent_profile_id_fkey"
            columns: ["assigned_agent_profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "property_inspections_created_by_profile_id_fkey"
            columns: ["created_by_profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "property_inspections_property_id_fkey"
            columns: ["property_id"]
            isOneToOne: false
            referencedRelation: "properties"
            referencedColumns: ["id"]
          },
        ]
      }
      property_ownership_transfers: {
        Row: {
          from_user_id: string
          id: string
          initiated_by: string
          ownership_share: number
          property_id: string
          reason: string | null
          to_user_id: string
          transferred_at: string
          was_primary: boolean
        }
        ComputedFields: never
        Insert: {
          from_user_id: string
          id?: string
          initiated_by: string
          ownership_share: number
          property_id: string
          reason?: string | null
          to_user_id: string
          transferred_at?: string
          was_primary: boolean
        }
        Update: {
          from_user_id?: string
          id?: string
          initiated_by?: string
          ownership_share?: number
          property_id?: string
          reason?: string | null
          to_user_id?: string
          transferred_at?: string
          was_primary?: boolean
        }
        Relationships: [
          {
            foreignKeyName: "property_ownership_transfers_from_user_id_fkey"
            columns: ["from_user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "property_ownership_transfers_initiated_by_fkey"
            columns: ["initiated_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "property_ownership_transfers_property_id_fkey"
            columns: ["property_id"]
            isOneToOne: false
            referencedRelation: "properties"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "property_ownership_transfers_to_user_id_fkey"
            columns: ["to_user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      property_ownerships: {
        Row: {
          assigned_at: string
          id: string
          is_primary_owner: boolean
          landlord_user_id: string
          ownership_share: number
          property_id: string
        }
        ComputedFields: never
        Insert: {
          assigned_at?: string
          id?: string
          is_primary_owner?: boolean
          landlord_user_id: string
          ownership_share?: number
          property_id: string
        }
        Update: {
          assigned_at?: string
          id?: string
          is_primary_owner?: boolean
          landlord_user_id?: string
          ownership_share?: number
          property_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "property_ownerships_landlord_user_id_fkey"
            columns: ["landlord_user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "property_ownerships_property_id_fkey"
            columns: ["property_id"]
            isOneToOne: false
            referencedRelation: "properties"
            referencedColumns: ["id"]
          },
        ]
      }
      property_team_task_updates: {
        Row: {
          actor_profile_id: string
          created_at: string
          from_status: string
          id: string
          message: string
          task_id: string
          to_status: string
        }
        ComputedFields: never
        Insert: {
          actor_profile_id: string
          created_at?: string
          from_status: string
          id?: string
          message: string
          task_id: string
          to_status: string
        }
        Update: {
          actor_profile_id?: string
          created_at?: string
          from_status?: string
          id?: string
          message?: string
          task_id?: string
          to_status?: string
        }
        Relationships: [
          {
            foreignKeyName: "property_team_task_updates_actor_profile_id_fkey"
            columns: ["actor_profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "property_team_task_updates_task_id_fkey"
            columns: ["task_id"]
            isOneToOne: false
            referencedRelation: "property_team_tasks"
            referencedColumns: ["id"]
          },
        ]
      }
      property_team_tasks: {
        Row: {
          assigned_agent_profile_id: string | null
          completed_at: string | null
          created_at: string
          created_by_profile_id: string
          description: string | null
          due_at: string | null
          id: string
          priority: string
          property_id: string
          status: string
          title: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          assigned_agent_profile_id?: string | null
          completed_at?: string | null
          created_at?: string
          created_by_profile_id: string
          description?: string | null
          due_at?: string | null
          id?: string
          priority?: string
          property_id: string
          status?: string
          title: string
          updated_at?: string
        }
        Update: {
          assigned_agent_profile_id?: string | null
          completed_at?: string | null
          created_at?: string
          created_by_profile_id?: string
          description?: string | null
          due_at?: string | null
          id?: string
          priority?: string
          property_id?: string
          status?: string
          title?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "property_team_tasks_assigned_agent_profile_id_fkey"
            columns: ["assigned_agent_profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "property_team_tasks_created_by_profile_id_fkey"
            columns: ["created_by_profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "property_team_tasks_property_id_fkey"
            columns: ["property_id"]
            isOneToOne: false
            referencedRelation: "properties"
            referencedColumns: ["id"]
          },
        ]
      }
      referral_attribution_snapshots: {
        Row: {
          attributed: boolean
          attribution_reason: string | null
          booking_id: string
          created_at: string
          id: string
          referral_id: string | null
          referrer_user_id: string | null
        }
        ComputedFields: never
        Insert: {
          attributed?: boolean
          attribution_reason?: string | null
          booking_id: string
          created_at?: string
          id?: string
          referral_id?: string | null
          referrer_user_id?: string | null
        }
        Update: {
          attributed?: boolean
          attribution_reason?: string | null
          booking_id?: string
          created_at?: string
          id?: string
          referral_id?: string | null
          referrer_user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "referral_attribution_snapshots_booking_id_fkey"
            columns: ["booking_id"]
            isOneToOne: true
            referencedRelation: "bookings"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "referral_attribution_snapshots_referral_id_fkey"
            columns: ["referral_id"]
            isOneToOne: false
            referencedRelation: "referrals"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "referral_attribution_snapshots_referrer_user_id_fkey"
            columns: ["referrer_user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      referral_codes: {
        Row: {
          code: string
          created_at: string
          id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          code: string
          created_at?: string
          id?: string
          user_id: string
        }
        Update: {
          code?: string
          created_at?: string
          id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "referral_codes_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: true
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      referrals: {
        Row: {
          attributed_at: string
          attribution_source: Database["public"]["Enums"]["referral_attribution_source"]
          created_at: string
          id: string
          referral_code_id: string
          referred_user_id: string
          referrer_user_id: string
          status: Database["public"]["Enums"]["referral_status"]
        }
        ComputedFields: never
        Insert: {
          attributed_at?: string
          attribution_source?: Database["public"]["Enums"]["referral_attribution_source"]
          created_at?: string
          id?: string
          referral_code_id: string
          referred_user_id: string
          referrer_user_id: string
          status?: Database["public"]["Enums"]["referral_status"]
        }
        Update: {
          attributed_at?: string
          attribution_source?: Database["public"]["Enums"]["referral_attribution_source"]
          created_at?: string
          id?: string
          referral_code_id?: string
          referred_user_id?: string
          referrer_user_id?: string
          status?: Database["public"]["Enums"]["referral_status"]
        }
        Relationships: [
          {
            foreignKeyName: "referrals_referral_code_id_fkey"
            columns: ["referral_code_id"]
            isOneToOne: false
            referencedRelation: "referral_codes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "referrals_referred_user_id_fkey"
            columns: ["referred_user_id"]
            isOneToOne: true
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "referrals_referrer_user_id_fkey"
            columns: ["referrer_user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      refunds: {
        Row: {
          amount_kobo: number
          approved_at: string | null
          approved_by: string | null
          booking_id: string
          created_at: string
          currency: string
          decision_reason: string | null
          id: string
          processed_at: string | null
          reason: string
          rejected_at: string | null
          rejected_by: string | null
          rejection_reason: string | null
          requested_by: string
          status: string
        }
        ComputedFields: never
        Insert: {
          amount_kobo: number
          approved_at?: string | null
          approved_by?: string | null
          booking_id: string
          created_at?: string
          currency?: string
          decision_reason?: string | null
          id?: string
          processed_at?: string | null
          reason: string
          rejected_at?: string | null
          rejected_by?: string | null
          rejection_reason?: string | null
          requested_by: string
          status?: string
        }
        Update: {
          amount_kobo?: number
          approved_at?: string | null
          approved_by?: string | null
          booking_id?: string
          created_at?: string
          currency?: string
          decision_reason?: string | null
          id?: string
          processed_at?: string | null
          reason?: string
          rejected_at?: string | null
          rejected_by?: string | null
          rejection_reason?: string | null
          requested_by?: string
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "refunds_approved_by_fkey"
            columns: ["approved_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "refunds_booking_id_fkey"
            columns: ["booking_id"]
            isOneToOne: false
            referencedRelation: "bookings"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "refunds_rejected_by_fkey"
            columns: ["rejected_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "refunds_requested_by_fkey"
            columns: ["requested_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      retention_policies: {
        Row: {
          action: Database["public"]["Enums"]["retention_action"]
          approval_reference: string | null
          approved_at: string | null
          approved_by: string | null
          created_at: string
          data_category: string
          description: string | null
          eligibility_predicate: string | null
          id: string
          retention_period_days: number | null
          target_table: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          action?: Database["public"]["Enums"]["retention_action"]
          approval_reference?: string | null
          approved_at?: string | null
          approved_by?: string | null
          created_at?: string
          data_category: string
          description?: string | null
          eligibility_predicate?: string | null
          id?: string
          retention_period_days?: number | null
          target_table: string
          updated_at?: string
        }
        Update: {
          action?: Database["public"]["Enums"]["retention_action"]
          approval_reference?: string | null
          approved_at?: string | null
          approved_by?: string | null
          created_at?: string
          data_category?: string
          description?: string | null
          eligibility_predicate?: string | null
          id?: string
          retention_period_days?: number | null
          target_table?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "retention_policies_approved_by_fkey"
            columns: ["approved_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      retention_runs: {
        Row: {
          completed_at: string | null
          detail: NonNullable<Json>
          error_message: string | null
          id: string
          initiated_by: string | null
          mode: Database["public"]["Enums"]["retention_run_mode"]
          policy_id: string
          records_affected: number
          records_examined: number
          started_at: string
          status: Database["public"]["Enums"]["retention_run_status"]
        }
        ComputedFields: never
        Insert: {
          completed_at?: string | null
          detail?: NonNullable<Json>
          error_message?: string | null
          id?: string
          initiated_by?: string | null
          mode: Database["public"]["Enums"]["retention_run_mode"]
          policy_id: string
          records_affected?: number
          records_examined?: number
          started_at?: string
          status?: Database["public"]["Enums"]["retention_run_status"]
        }
        Update: {
          completed_at?: string | null
          detail?: NonNullable<Json>
          error_message?: string | null
          id?: string
          initiated_by?: string | null
          mode?: Database["public"]["Enums"]["retention_run_mode"]
          policy_id?: string
          records_affected?: number
          records_examined?: number
          started_at?: string
          status?: Database["public"]["Enums"]["retention_run_status"]
        }
        Relationships: [
          {
            foreignKeyName: "retention_runs_initiated_by_fkey"
            columns: ["initiated_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "retention_runs_policy_id_fkey"
            columns: ["policy_id"]
            isOneToOne: false
            referencedRelation: "retention_policies"
            referencedColumns: ["id"]
          },
        ]
      }
      review_images: {
        Row: {
          cloudinary_public_id: string | null
          created_at: string
          display_order: number
          id: string
          review_id: string
          storage_path: string
          uploaded_by: string
        }
        ComputedFields: never
        Insert: {
          cloudinary_public_id?: string | null
          created_at?: string
          display_order?: number
          id?: string
          review_id: string
          storage_path: string
          uploaded_by: string
        }
        Update: {
          cloudinary_public_id?: string | null
          created_at?: string
          display_order?: number
          id?: string
          review_id?: string
          storage_path?: string
          uploaded_by?: string
        }
        Relationships: [
          {
            foreignKeyName: "review_images_review_id_fkey"
            columns: ["review_id"]
            isOneToOne: false
            referencedRelation: "reviews"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "review_images_uploaded_by_fkey"
            columns: ["uploaded_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      review_reports: {
        Row: {
          created_at: string
          id: string
          reason: string
          reporter_id: string
          resolution_note: string | null
          review_id: string
          reviewed_at: string | null
          reviewed_by: string | null
          status: Database["public"]["Enums"]["review_report_status"]
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          reason: string
          reporter_id: string
          resolution_note?: string | null
          review_id: string
          reviewed_at?: string | null
          reviewed_by?: string | null
          status?: Database["public"]["Enums"]["review_report_status"]
        }
        Update: {
          created_at?: string
          id?: string
          reason?: string
          reporter_id?: string
          resolution_note?: string | null
          review_id?: string
          reviewed_at?: string | null
          reviewed_by?: string | null
          status?: Database["public"]["Enums"]["review_report_status"]
        }
        Relationships: [
          {
            foreignKeyName: "review_reports_reporter_id_fkey"
            columns: ["reporter_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "review_reports_review_id_fkey"
            columns: ["review_id"]
            isOneToOne: false
            referencedRelation: "reviews"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "review_reports_reviewed_by_fkey"
            columns: ["reviewed_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      review_responses: {
        Row: {
          body: string
          created_at: string
          id: string
          responder_id: string
          review_id: string
        }
        ComputedFields: never
        Insert: {
          body: string
          created_at?: string
          id?: string
          responder_id: string
          review_id: string
        }
        Update: {
          body?: string
          created_at?: string
          id?: string
          responder_id?: string
          review_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "review_responses_responder_id_fkey"
            columns: ["responder_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "review_responses_review_id_fkey"
            columns: ["review_id"]
            isOneToOne: true
            referencedRelation: "reviews"
            referencedColumns: ["id"]
          },
        ]
      }
      reviews: {
        Row: {
          body: string | null
          booking_id: string
          created_at: string
          id: string
          property_id: string
          rating: number
          status: Database["public"]["Enums"]["review_status"]
          student_id: string
          title: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          body?: string | null
          booking_id: string
          created_at?: string
          id?: string
          property_id: string
          rating: number
          status?: Database["public"]["Enums"]["review_status"]
          student_id: string
          title?: string | null
          updated_at?: string
        }
        Update: {
          body?: string | null
          booking_id?: string
          created_at?: string
          id?: string
          property_id?: string
          rating?: number
          status?: Database["public"]["Enums"]["review_status"]
          student_id?: string
          title?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "reviews_booking_id_fkey"
            columns: ["booking_id"]
            isOneToOne: true
            referencedRelation: "bookings"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reviews_property_id_fkey"
            columns: ["property_id"]
            isOneToOne: false
            referencedRelation: "properties"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reviews_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      risk_flags: {
        Row: {
          assigned_to: string | null
          category: Database["public"]["Enums"]["risk_flag_category"]
          created_at: string
          description: string
          evidence: NonNullable<Json>
          id: string
          raised_at: string
          raised_by: string
          reference: string
          resolution_note: string | null
          resolved_at: string | null
          resolved_by: string | null
          severity: Database["public"]["Enums"]["risk_severity"]
          status: Database["public"]["Enums"]["risk_flag_status"]
          subject_id: string | null
          subject_type: string
          title: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          assigned_to?: string | null
          category: Database["public"]["Enums"]["risk_flag_category"]
          created_at?: string
          description: string
          evidence?: NonNullable<Json>
          id?: string
          raised_at?: string
          raised_by: string
          reference: string
          resolution_note?: string | null
          resolved_at?: string | null
          resolved_by?: string | null
          severity?: Database["public"]["Enums"]["risk_severity"]
          status?: Database["public"]["Enums"]["risk_flag_status"]
          subject_id?: string | null
          subject_type: string
          title: string
          updated_at?: string
        }
        Update: {
          assigned_to?: string | null
          category?: Database["public"]["Enums"]["risk_flag_category"]
          created_at?: string
          description?: string
          evidence?: NonNullable<Json>
          id?: string
          raised_at?: string
          raised_by?: string
          reference?: string
          resolution_note?: string | null
          resolved_at?: string | null
          resolved_by?: string | null
          severity?: Database["public"]["Enums"]["risk_severity"]
          status?: Database["public"]["Enums"]["risk_flag_status"]
          subject_id?: string | null
          subject_type?: string
          title?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "risk_flags_assigned_to_fkey"
            columns: ["assigned_to"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "risk_flags_raised_by_fkey"
            columns: ["raised_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "risk_flags_resolved_by_fkey"
            columns: ["resolved_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      risk_notes: {
        Row: {
          author_id: string
          body: string
          created_at: string
          flag_id: string
          id: string
          visibility: Database["public"]["Enums"]["risk_note_visibility"]
        }
        ComputedFields: never
        Insert: {
          author_id: string
          body: string
          created_at?: string
          flag_id: string
          id?: string
          visibility?: Database["public"]["Enums"]["risk_note_visibility"]
        }
        Update: {
          author_id?: string
          body?: string
          created_at?: string
          flag_id?: string
          id?: string
          visibility?: Database["public"]["Enums"]["risk_note_visibility"]
        }
        Relationships: [
          {
            foreignKeyName: "risk_notes_author_id_fkey"
            columns: ["author_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "risk_notes_flag_id_fkey"
            columns: ["flag_id"]
            isOneToOne: false
            referencedRelation: "risk_flags"
            referencedColumns: ["id"]
          },
        ]
      }
      risk_status_history: {
        Row: {
          changed_by: string
          created_at: string
          flag_id: string
          from_status: Database["public"]["Enums"]["risk_flag_status"] | null
          id: string
          reason: string | null
          to_status: Database["public"]["Enums"]["risk_flag_status"]
        }
        ComputedFields: never
        Insert: {
          changed_by: string
          created_at?: string
          flag_id: string
          from_status?: Database["public"]["Enums"]["risk_flag_status"] | null
          id?: string
          reason?: string | null
          to_status: Database["public"]["Enums"]["risk_flag_status"]
        }
        Update: {
          changed_by?: string
          created_at?: string
          flag_id?: string
          from_status?: Database["public"]["Enums"]["risk_flag_status"] | null
          id?: string
          reason?: string | null
          to_status?: Database["public"]["Enums"]["risk_flag_status"]
        }
        Relationships: [
          {
            foreignKeyName: "risk_status_history_changed_by_fkey"
            columns: ["changed_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "risk_status_history_flag_id_fkey"
            columns: ["flag_id"]
            isOneToOne: false
            referencedRelation: "risk_flags"
            referencedColumns: ["id"]
          },
        ]
      }
      role_permissions: {
        Row: {
          created_at: string
          permission_id: string
          role_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          permission_id: string
          role_id: string
        }
        Update: {
          created_at?: string
          permission_id?: string
          role_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "role_permissions_permission_id_fkey"
            columns: ["permission_id"]
            isOneToOne: false
            referencedRelation: "permissions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "role_permissions_role_id_fkey"
            columns: ["role_id"]
            isOneToOne: false
            referencedRelation: "roles"
            referencedColumns: ["id"]
          },
        ]
      }
      roles: {
        Row: {
          created_at: string
          description: string | null
          display_name: string
          id: string
          is_administrative: boolean
          is_assignable_via_api: boolean
          name: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          description?: string | null
          display_name: string
          id?: string
          is_administrative?: boolean
          is_assignable_via_api?: boolean
          name: string
        }
        Update: {
          created_at?: string
          description?: string | null
          display_name?: string
          id?: string
          is_administrative?: boolean
          is_assignable_via_api?: boolean
          name?: string
        }
        Relationships: []
      }
      security_events: {
        Row: {
          actor_type: string | null
          actor_user_id: string | null
          category: Database["public"]["Enums"]["security_event_category"]
          correlation_id: string | null
          created_at: string
          description: string
          disposition: string | null
          disposition_at: string | null
          disposition_by: string | null
          disposition_note: string | null
          id: string
          ip_address: unknown
          metadata: NonNullable<Json>
          outcome: Database["public"]["Enums"]["security_event_outcome"]
          resource_id: string | null
          resource_type: string | null
          severity: Database["public"]["Enums"]["audit_severity"]
          user_agent: string | null
        }
        ComputedFields: never
        Insert: {
          actor_type?: string | null
          actor_user_id?: string | null
          category: Database["public"]["Enums"]["security_event_category"]
          correlation_id?: string | null
          created_at?: string
          description: string
          disposition?: string | null
          disposition_at?: string | null
          disposition_by?: string | null
          disposition_note?: string | null
          id?: string
          ip_address?: unknown
          metadata?: NonNullable<Json>
          outcome?: Database["public"]["Enums"]["security_event_outcome"]
          resource_id?: string | null
          resource_type?: string | null
          severity?: Database["public"]["Enums"]["audit_severity"]
          user_agent?: string | null
        }
        Update: {
          actor_type?: string | null
          actor_user_id?: string | null
          category?: Database["public"]["Enums"]["security_event_category"]
          correlation_id?: string | null
          created_at?: string
          description?: string
          disposition?: string | null
          disposition_at?: string | null
          disposition_by?: string | null
          disposition_note?: string | null
          id?: string
          ip_address?: unknown
          metadata?: NonNullable<Json>
          outcome?: Database["public"]["Enums"]["security_event_outcome"]
          resource_id?: string | null
          resource_type?: string | null
          severity?: Database["public"]["Enums"]["audit_severity"]
          user_agent?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "security_events_actor_user_id_fkey"
            columns: ["actor_user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "security_events_disposition_by_fkey"
            columns: ["disposition_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      states: {
        Row: {
          code: string
          created_at: string
          id: string
          name: string
        }
        ComputedFields: never
        Insert: {
          code: string
          created_at?: string
          id?: string
          name: string
        }
        Update: {
          code?: string
          created_at?: string
          id?: string
          name?: string
        }
        Relationships: []
      }
      student_profiles: {
        Row: {
          created_at: string
          date_of_birth: string | null
          department: string | null
          faculty: string | null
          id: string
          level: string | null
          matric_number: string | null
          university_id: string | null
          updated_at: string
          user_id: string
          verification_status: Database["public"]["Enums"]["verification_status"]
          verified_at: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          date_of_birth?: string | null
          department?: string | null
          faculty?: string | null
          id?: string
          level?: string | null
          matric_number?: string | null
          university_id?: string | null
          updated_at?: string
          user_id: string
          verification_status?: Database["public"]["Enums"]["verification_status"]
          verified_at?: string | null
        }
        Update: {
          created_at?: string
          date_of_birth?: string | null
          department?: string | null
          faculty?: string | null
          id?: string
          level?: string | null
          matric_number?: string | null
          university_id?: string | null
          updated_at?: string
          user_id?: string
          verification_status?: Database["public"]["Enums"]["verification_status"]
          verified_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "student_profiles_university_fk"
            columns: ["university_id"]
            isOneToOne: false
            referencedRelation: "universities"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "student_profiles_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: true
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      support_tickets: {
        Row: {
          assigned_to: string | null
          booking_id: string | null
          category: Database["public"]["Enums"]["ticket_category"]
          closed_at: string | null
          created_at: string
          description: string
          escalated_by: string | null
          first_response_at: string | null
          id: string
          payment_attempt_id: string | null
          priority: Database["public"]["Enums"]["ticket_priority"]
          property_id: string | null
          reference: string
          requester_id: string
          requester_role: string
          resolution_note: string | null
          resolved_at: string | null
          review_id: string | null
          sla_due_at: string | null
          status: Database["public"]["Enums"]["ticket_status"]
          subject: string
          updated_at: string
          verification_case_id: string | null
        }
        ComputedFields: never
        Insert: {
          assigned_to?: string | null
          booking_id?: string | null
          category: Database["public"]["Enums"]["ticket_category"]
          closed_at?: string | null
          created_at?: string
          description: string
          escalated_by?: string | null
          first_response_at?: string | null
          id?: string
          payment_attempt_id?: string | null
          priority?: Database["public"]["Enums"]["ticket_priority"]
          property_id?: string | null
          reference: string
          requester_id: string
          requester_role: string
          resolution_note?: string | null
          resolved_at?: string | null
          review_id?: string | null
          sla_due_at?: string | null
          status?: Database["public"]["Enums"]["ticket_status"]
          subject: string
          updated_at?: string
          verification_case_id?: string | null
        }
        Update: {
          assigned_to?: string | null
          booking_id?: string | null
          category?: Database["public"]["Enums"]["ticket_category"]
          closed_at?: string | null
          created_at?: string
          description?: string
          escalated_by?: string | null
          first_response_at?: string | null
          id?: string
          payment_attempt_id?: string | null
          priority?: Database["public"]["Enums"]["ticket_priority"]
          property_id?: string | null
          reference?: string
          requester_id?: string
          requester_role?: string
          resolution_note?: string | null
          resolved_at?: string | null
          review_id?: string | null
          sla_due_at?: string | null
          status?: Database["public"]["Enums"]["ticket_status"]
          subject?: string
          updated_at?: string
          verification_case_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "support_tickets_assigned_to_fkey"
            columns: ["assigned_to"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "support_tickets_booking_id_fkey"
            columns: ["booking_id"]
            isOneToOne: false
            referencedRelation: "bookings"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "support_tickets_escalated_by_fkey"
            columns: ["escalated_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "support_tickets_payment_attempt_id_fkey"
            columns: ["payment_attempt_id"]
            isOneToOne: false
            referencedRelation: "payment_attempts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "support_tickets_payment_attempt_id_fkey"
            columns: ["payment_attempt_id"]
            isOneToOne: false
            referencedRelation: "v_financial_reconciliation_summary"
            referencedColumns: ["payment_attempt_id"]
          },
          {
            foreignKeyName: "support_tickets_property_id_fkey"
            columns: ["property_id"]
            isOneToOne: false
            referencedRelation: "properties"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "support_tickets_requester_id_fkey"
            columns: ["requester_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "support_tickets_review_id_fkey"
            columns: ["review_id"]
            isOneToOne: false
            referencedRelation: "reviews"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "support_tickets_verification_case_id_fkey"
            columns: ["verification_case_id"]
            isOneToOne: false
            referencedRelation: "verification_cases"
            referencedColumns: ["id"]
          },
        ]
      }
      tenant_complaint_updates: {
        Row: {
          actor_profile_id: string
          complaint_id: string
          created_at: string
          id: string
          message: string
          update_type: string
          visibility: string
        }
        ComputedFields: never
        Insert: {
          actor_profile_id: string
          complaint_id: string
          created_at?: string
          id?: string
          message: string
          update_type: string
          visibility?: string
        }
        Update: {
          actor_profile_id?: string
          complaint_id?: string
          created_at?: string
          id?: string
          message?: string
          update_type?: string
          visibility?: string
        }
        Relationships: [
          {
            foreignKeyName: "tenant_complaint_updates_actor_profile_id_fkey"
            columns: ["actor_profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tenant_complaint_updates_complaint_id_fkey"
            columns: ["complaint_id"]
            isOneToOne: false
            referencedRelation: "tenant_complaints"
            referencedColumns: ["id"]
          },
        ]
      }
      tenant_complaints: {
        Row: {
          booking_id: string | null
          category: string
          created_at: string
          description: string
          id: string
          priority: string
          property_id: string
          requester_profile_id: string
          status: string
          subject: string
          unit_id: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          booking_id?: string | null
          category: string
          created_at?: string
          description: string
          id?: string
          priority?: string
          property_id: string
          requester_profile_id: string
          status?: string
          subject: string
          unit_id?: string | null
          updated_at?: string
        }
        Update: {
          booking_id?: string | null
          category?: string
          created_at?: string
          description?: string
          id?: string
          priority?: string
          property_id?: string
          requester_profile_id?: string
          status?: string
          subject?: string
          unit_id?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "tenant_complaint_unit_property_fk"
            columns: ["unit_id", "property_id"]
            isOneToOne: false
            referencedRelation: "units"
            referencedColumns: ["id", "property_id"]
          },
          {
            foreignKeyName: "tenant_complaints_booking_id_fkey"
            columns: ["booking_id"]
            isOneToOne: false
            referencedRelation: "bookings"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tenant_complaints_property_id_fkey"
            columns: ["property_id"]
            isOneToOne: false
            referencedRelation: "properties"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tenant_complaints_requester_profile_id_fkey"
            columns: ["requester_profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      ticket_assignments: {
        Row: {
          assigned_by: string
          assigned_to: string | null
          created_at: string
          id: string
          reason: string | null
          ticket_id: string
        }
        ComputedFields: never
        Insert: {
          assigned_by: string
          assigned_to?: string | null
          created_at?: string
          id?: string
          reason?: string | null
          ticket_id: string
        }
        Update: {
          assigned_by?: string
          assigned_to?: string | null
          created_at?: string
          id?: string
          reason?: string | null
          ticket_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "ticket_assignments_assigned_by_fkey"
            columns: ["assigned_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ticket_assignments_assigned_to_fkey"
            columns: ["assigned_to"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ticket_assignments_ticket_id_fkey"
            columns: ["ticket_id"]
            isOneToOne: false
            referencedRelation: "support_tickets"
            referencedColumns: ["id"]
          },
        ]
      }
      ticket_attachments: {
        Row: {
          content_type: string
          created_at: string
          file_name: string
          id: string
          size_bytes: number
          storage_path: string
          ticket_id: string
          uploaded_by: string
        }
        ComputedFields: never
        Insert: {
          content_type: string
          created_at?: string
          file_name: string
          id?: string
          size_bytes: number
          storage_path: string
          ticket_id: string
          uploaded_by: string
        }
        Update: {
          content_type?: string
          created_at?: string
          file_name?: string
          id?: string
          size_bytes?: number
          storage_path?: string
          ticket_id?: string
          uploaded_by?: string
        }
        Relationships: [
          {
            foreignKeyName: "ticket_attachments_ticket_id_fkey"
            columns: ["ticket_id"]
            isOneToOne: false
            referencedRelation: "support_tickets"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ticket_attachments_uploaded_by_fkey"
            columns: ["uploaded_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      ticket_messages: {
        Row: {
          body: string
          created_at: string
          id: string
          sender_id: string
          ticket_id: string
          visibility: Database["public"]["Enums"]["ticket_message_visibility"]
        }
        ComputedFields: never
        Insert: {
          body: string
          created_at?: string
          id?: string
          sender_id: string
          ticket_id: string
          visibility?: Database["public"]["Enums"]["ticket_message_visibility"]
        }
        Update: {
          body?: string
          created_at?: string
          id?: string
          sender_id?: string
          ticket_id?: string
          visibility?: Database["public"]["Enums"]["ticket_message_visibility"]
        }
        Relationships: [
          {
            foreignKeyName: "ticket_messages_sender_id_fkey"
            columns: ["sender_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ticket_messages_ticket_id_fkey"
            columns: ["ticket_id"]
            isOneToOne: false
            referencedRelation: "support_tickets"
            referencedColumns: ["id"]
          },
        ]
      }
      ticket_status_history: {
        Row: {
          changed_by: string
          created_at: string
          from_status: Database["public"]["Enums"]["ticket_status"] | null
          id: string
          reason: string | null
          ticket_id: string
          to_status: Database["public"]["Enums"]["ticket_status"]
        }
        ComputedFields: never
        Insert: {
          changed_by: string
          created_at?: string
          from_status?: Database["public"]["Enums"]["ticket_status"] | null
          id?: string
          reason?: string | null
          ticket_id: string
          to_status: Database["public"]["Enums"]["ticket_status"]
        }
        Update: {
          changed_by?: string
          created_at?: string
          from_status?: Database["public"]["Enums"]["ticket_status"] | null
          id?: string
          reason?: string | null
          ticket_id?: string
          to_status?: Database["public"]["Enums"]["ticket_status"]
        }
        Relationships: [
          {
            foreignKeyName: "ticket_status_history_changed_by_fkey"
            columns: ["changed_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ticket_status_history_ticket_id_fkey"
            columns: ["ticket_id"]
            isOneToOne: false
            referencedRelation: "support_tickets"
            referencedColumns: ["id"]
          },
        ]
      }
      unit_facilities: {
        Row: {
          facility: string
          unit_id: string
        }
        ComputedFields: never
        Insert: {
          facility: string
          unit_id: string
        }
        Update: {
          facility?: string
          unit_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "unit_facilities_unit_id_fkey"
            columns: ["unit_id"]
            isOneToOne: false
            referencedRelation: "units"
            referencedColumns: ["id"]
          },
        ]
      }
      unit_images: {
        Row: {
          bytes: number | null
          cloudinary_asset_id: string | null
          cloudinary_public_id: string | null
          created_at: string
          deletion_status: Database["public"]["Enums"]["media_deletion_status"]
          display_order: number
          format: string | null
          height: number | null
          id: string
          is_cover: boolean
          media_type: Database["public"]["Enums"]["media_type"]
          storage_path: string | null
          unit_id: string
          uploaded_by: string | null
          width: number | null
        }
        ComputedFields: never
        Insert: {
          bytes?: number | null
          cloudinary_asset_id?: string | null
          cloudinary_public_id?: string | null
          created_at?: string
          deletion_status?: Database["public"]["Enums"]["media_deletion_status"]
          display_order?: number
          format?: string | null
          height?: number | null
          id?: string
          is_cover?: boolean
          media_type?: Database["public"]["Enums"]["media_type"]
          storage_path?: string | null
          unit_id: string
          uploaded_by?: string | null
          width?: number | null
        }
        Update: {
          bytes?: number | null
          cloudinary_asset_id?: string | null
          cloudinary_public_id?: string | null
          created_at?: string
          deletion_status?: Database["public"]["Enums"]["media_deletion_status"]
          display_order?: number
          format?: string | null
          height?: number | null
          id?: string
          is_cover?: boolean
          media_type?: Database["public"]["Enums"]["media_type"]
          storage_path?: string | null
          unit_id?: string
          uploaded_by?: string | null
          width?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "unit_images_unit_id_fkey"
            columns: ["unit_id"]
            isOneToOne: false
            referencedRelation: "units"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "unit_images_uploaded_by_fkey"
            columns: ["uploaded_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      units: {
        Row: {
          available_from: string | null
          capacity: number
          caution_fee_kobo: number
          created_at: string
          deleted_at: string | null
          floor_id: string | null
          id: string
          legal_fee_kobo: number
          name: string
          property_id: string
          rent_kobo: number
          status: Database["public"]["Enums"]["unit_status"]
          unit_type: Database["public"]["Enums"]["unit_type"]
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          available_from?: string | null
          capacity?: number
          caution_fee_kobo?: number
          created_at?: string
          deleted_at?: string | null
          floor_id?: string | null
          id?: string
          legal_fee_kobo?: number
          name: string
          property_id: string
          rent_kobo: number
          status?: Database["public"]["Enums"]["unit_status"]
          unit_type: Database["public"]["Enums"]["unit_type"]
          updated_at?: string
        }
        Update: {
          available_from?: string | null
          capacity?: number
          caution_fee_kobo?: number
          created_at?: string
          deleted_at?: string | null
          floor_id?: string | null
          id?: string
          legal_fee_kobo?: number
          name?: string
          property_id?: string
          rent_kobo?: number
          status?: Database["public"]["Enums"]["unit_status"]
          unit_type?: Database["public"]["Enums"]["unit_type"]
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "units_property_id_fkey"
            columns: ["property_id"]
            isOneToOne: false
            referencedRelation: "properties"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "units_floor_property_fkey"
            columns: ["floor_id", "property_id"]
            isOneToOne: false
            referencedRelation: "floors"
            referencedColumns: ["id", "property_id"]
          },
        ]
      }
      universities: {
        Row: {
          city_id: string | null
          created_at: string
          id: string
          name: string
          short_name: string | null
          slug: string | null
          state_id: string
          type: Database["public"]["Enums"]["university_type"]
        }
        ComputedFields: never
        Insert: {
          city_id?: string | null
          created_at?: string
          id?: string
          name: string
          short_name?: string | null
          slug?: string | null
          state_id: string
          type?: Database["public"]["Enums"]["university_type"]
        }
        Update: {
          city_id?: string | null
          created_at?: string
          id?: string
          name?: string
          short_name?: string | null
          slug?: string | null
          state_id?: string
          type?: Database["public"]["Enums"]["university_type"]
        }
        Relationships: [
          {
            foreignKeyName: "universities_city_id_fkey"
            columns: ["city_id"]
            isOneToOne: false
            referencedRelation: "cities"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "universities_state_id_fkey"
            columns: ["state_id"]
            isOneToOne: false
            referencedRelation: "states"
            referencedColumns: ["id"]
          },
        ]
      }
      user_permissions: {
        Row: {
          granted: boolean
          granted_at: string
          granted_by: string | null
          id: string
          permission_id: string
          reason: string | null
          revocation_reason: string | null
          revoked_at: string | null
          revoked_by: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          granted?: boolean
          granted_at?: string
          granted_by?: string | null
          id?: string
          permission_id: string
          reason?: string | null
          revocation_reason?: string | null
          revoked_at?: string | null
          revoked_by?: string | null
          user_id: string
        }
        Update: {
          granted?: boolean
          granted_at?: string
          granted_by?: string | null
          id?: string
          permission_id?: string
          reason?: string | null
          revocation_reason?: string | null
          revoked_at?: string | null
          revoked_by?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "user_permissions_granted_by_fkey"
            columns: ["granted_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "user_permissions_permission_id_fkey"
            columns: ["permission_id"]
            isOneToOne: false
            referencedRelation: "permissions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "user_permissions_revoked_by_fkey"
            columns: ["revoked_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "user_permissions_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      user_roles: {
        Row: {
          assigned_at: string
          assigned_by: string | null
          created_at: string
          expires_at: string | null
          id: string
          revoked_at: string | null
          revoked_by: string | null
          role_id: string
          status: Database["public"]["Enums"]["role_assignment_status"]
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          assigned_at?: string
          assigned_by?: string | null
          created_at?: string
          expires_at?: string | null
          id?: string
          revoked_at?: string | null
          revoked_by?: string | null
          role_id: string
          status?: Database["public"]["Enums"]["role_assignment_status"]
          updated_at?: string
          user_id: string
        }
        Update: {
          assigned_at?: string
          assigned_by?: string | null
          created_at?: string
          expires_at?: string | null
          id?: string
          revoked_at?: string | null
          revoked_by?: string | null
          role_id?: string
          status?: Database["public"]["Enums"]["role_assignment_status"]
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "user_roles_assigned_by_fkey"
            columns: ["assigned_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "user_roles_revoked_by_fkey"
            columns: ["revoked_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "user_roles_role_id_fkey"
            columns: ["role_id"]
            isOneToOne: false
            referencedRelation: "roles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "user_roles_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      user_status_history: {
        Row: {
          changed_at: string
          changed_by: string | null
          id: string
          new_status: Database["public"]["Enums"]["account_status"]
          previous_status: Database["public"]["Enums"]["account_status"] | null
          reason: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          changed_at?: string
          changed_by?: string | null
          id?: string
          new_status: Database["public"]["Enums"]["account_status"]
          previous_status?: Database["public"]["Enums"]["account_status"] | null
          reason?: string | null
          user_id: string
        }
        Update: {
          changed_at?: string
          changed_by?: string | null
          id?: string
          new_status?: Database["public"]["Enums"]["account_status"]
          previous_status?: Database["public"]["Enums"]["account_status"] | null
          reason?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "user_status_history_changed_by_fkey"
            columns: ["changed_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "user_status_history_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      verification_case_assignments: {
        Row: { verification_case_id: string; reviewer_id: string; assigned_by: string; assigned_at: string; updated_at: string }
        Insert: { verification_case_id: string; reviewer_id: string; assigned_by: string; assigned_at?: string; updated_at?: string }
        Update: { verification_case_id?: string; reviewer_id?: string; assigned_by?: string; assigned_at?: string; updated_at?: string }
        Relationships: [
          { foreignKeyName: "verification_case_assignments_verification_case_id_fkey"; columns: ["verification_case_id"]; isOneToOne: true; referencedRelation: "verification_cases"; referencedColumns: ["id"] },
          { foreignKeyName: "verification_case_assignments_reviewer_id_fkey"; columns: ["reviewer_id"]; isOneToOne: false; referencedRelation: "profiles"; referencedColumns: ["id"] },
          { foreignKeyName: "verification_case_assignments_assigned_by_fkey"; columns: ["assigned_by"]; isOneToOne: false; referencedRelation: "profiles"; referencedColumns: ["id"] }
        ]
        ComputedFields: never
      }
      verification_case_assignment_history: {
        Row: { id: string; verification_case_id: string; previous_reviewer_id: string | null; new_reviewer_id: string | null; changed_by: string; action: string; note: string | null; created_at: string }
        Insert: { id?: string; verification_case_id: string; previous_reviewer_id?: string | null; new_reviewer_id?: string | null; changed_by: string; action: string; note?: string | null; created_at?: string }
        Update: { id?: string; verification_case_id?: string; previous_reviewer_id?: string | null; new_reviewer_id?: string | null; changed_by?: string; action?: string; note?: string | null; created_at?: string }
        Relationships: [
          { foreignKeyName: "verification_case_assignment_history_verification_case_id_fkey"; columns: ["verification_case_id"]; isOneToOne: false; referencedRelation: "verification_cases"; referencedColumns: ["id"] },
          { foreignKeyName: "verification_case_assignment_history_previous_reviewer_id_fkey"; columns: ["previous_reviewer_id"]; isOneToOne: false; referencedRelation: "profiles"; referencedColumns: ["id"] },
          { foreignKeyName: "verification_case_assignment_history_new_reviewer_id_fkey"; columns: ["new_reviewer_id"]; isOneToOne: false; referencedRelation: "profiles"; referencedColumns: ["id"] },
          { foreignKeyName: "verification_case_assignment_history_changed_by_fkey"; columns: ["changed_by"]; isOneToOne: false; referencedRelation: "profiles"; referencedColumns: ["id"] }
        ]
        ComputedFields: never
      }
      verification_cases: {
        Row: {
          created_at: string
          decision_notes: string | null
          entity_property_id: string | null
          entity_type: Database["public"]["Enums"]["verification_entity_type"]
          entity_user_id: string | null
          id: string
          reviewed_at: string | null
          reviewed_by: string | null
          status: Database["public"]["Enums"]["verification_status"]
          submitted_at: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          decision_notes?: string | null
          entity_property_id?: string | null
          entity_type: Database["public"]["Enums"]["verification_entity_type"]
          entity_user_id?: string | null
          id?: string
          reviewed_at?: string | null
          reviewed_by?: string | null
          status?: Database["public"]["Enums"]["verification_status"]
          submitted_at?: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          decision_notes?: string | null
          entity_property_id?: string | null
          entity_type?: Database["public"]["Enums"]["verification_entity_type"]
          entity_user_id?: string | null
          id?: string
          reviewed_at?: string | null
          reviewed_by?: string | null
          status?: Database["public"]["Enums"]["verification_status"]
          submitted_at?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "verification_cases_entity_property_id_fkey"
            columns: ["entity_property_id"]
            isOneToOne: false
            referencedRelation: "properties"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "verification_cases_entity_user_id_fkey"
            columns: ["entity_user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "verification_cases_reviewed_by_fkey"
            columns: ["reviewed_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      verification_decisions: {
        Row: {
          decided_at: string
          decided_by: string
          decision: Database["public"]["Enums"]["verification_decision"]
          id: string
          reason: string | null
          verification_case_id: string
        }
        ComputedFields: never
        Insert: {
          decided_at?: string
          decided_by: string
          decision: Database["public"]["Enums"]["verification_decision"]
          id?: string
          reason?: string | null
          verification_case_id: string
        }
        Update: {
          decided_at?: string
          decided_by?: string
          decision?: Database["public"]["Enums"]["verification_decision"]
          id?: string
          reason?: string | null
          verification_case_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "verification_decisions_decided_by_fkey"
            columns: ["decided_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "verification_decisions_verification_case_id_fkey"
            columns: ["verification_case_id"]
            isOneToOne: false
            referencedRelation: "verification_cases"
            referencedColumns: ["id"]
          },
        ]
      }
      verification_document_decisions: {
        Row: {
          id: string
          verification_document_id: string
          verification_case_id: string
          decision: string
          reason: string | null
          decided_by: string
          decided_at: string
        }
        ComputedFields: never
        Insert: {
          id?: string
          verification_document_id: string
          verification_case_id: string
          decision: string
          reason?: string | null
          decided_by: string
          decided_at?: string
        }
        Update: {
          id?: string
          verification_document_id?: string
          verification_case_id?: string
          decision?: string
          reason?: string | null
          decided_by?: string
          decided_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "verification_document_decisions_decided_by_fkey"
            columns: ["decided_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "verification_document_decisions_verification_case_id_fkey"
            columns: ["verification_case_id"]
            isOneToOne: false
            referencedRelation: "verification_cases"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "verification_document_decisions_verification_document_id_fkey"
            columns: ["verification_document_id"]
            isOneToOne: false
            referencedRelation: "verification_documents"
            referencedColumns: ["id"]
          },
        ]
      }
      verification_documents: {
        Row: {
          created_at: string
          evidence_type: Database["public"]["Enums"]["verification_evidence_type"]
          id: string
          review_reason: string | null
          review_status: string
          reviewed_at: string | null
          reviewed_by: string | null
          storage_path: string
          uploaded_by: string
          verification_case_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          evidence_type: Database["public"]["Enums"]["verification_evidence_type"]
          id?: string
          review_reason?: string | null
          review_status?: string
          reviewed_at?: string | null
          reviewed_by?: string | null
          storage_path: string
          uploaded_by: string
          verification_case_id: string
        }
        Update: {
          created_at?: string
          evidence_type?: Database["public"]["Enums"]["verification_evidence_type"]
          id?: string
          review_reason?: string | null
          review_status?: string
          reviewed_at?: string | null
          reviewed_by?: string | null
          storage_path?: string
          uploaded_by?: string
          verification_case_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "verification_documents_uploaded_by_fkey"
            columns: ["uploaded_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "verification_documents_verification_case_id_fkey"
            columns: ["verification_case_id"]
            isOneToOne: false
            referencedRelation: "verification_cases"
            referencedColumns: ["id"]
          },
        ]
      }
      webhook_events: {
        Row: {
          created_at: string
          event_type: string
          id: string
          last_processing_error: string | null
          payment_attempt_id: string | null
          processed_at: string | null
          processing_attempts: number
          processing_result: string | null
          processing_started_at: string | null
          provider_event_id: string | null
          raw_payload: NonNullable<Json>
          reference: string | null
          signature_valid: boolean
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          event_type: string
          id?: string
          last_processing_error?: string | null
          payment_attempt_id?: string | null
          processed_at?: string | null
          processing_attempts?: number
          processing_result?: string | null
          processing_started_at?: string | null
          provider_event_id?: string | null
          raw_payload: NonNullable<Json>
          reference?: string | null
          signature_valid?: boolean
        }
        Update: {
          created_at?: string
          event_type?: string
          id?: string
          last_processing_error?: string | null
          payment_attempt_id?: string | null
          processed_at?: string | null
          processing_attempts?: number
          processing_result?: string | null
          processing_started_at?: string | null
          provider_event_id?: string | null
          raw_payload?: NonNullable<Json>
          reference?: string | null
          signature_valid?: boolean
        }
        Relationships: [
          {
            foreignKeyName: "webhook_events_payment_attempt_id_fkey"
            columns: ["payment_attempt_id"]
            isOneToOne: false
            referencedRelation: "payment_attempts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "webhook_events_payment_attempt_id_fkey"
            columns: ["payment_attempt_id"]
            isOneToOne: false
            referencedRelation: "v_financial_reconciliation_summary"
            referencedColumns: ["payment_attempt_id"]
          },
        ]
      },
      floors: {
        Row: {
          created_at: string
          description: string | null
          id: string
          label: string
          level: number
          position: number
          property_id: string
          updated_at: string
        }
        Insert: {
          created_at?: string
          description?: string | null
          id?: string
          label: string
          level: number
          position?: number
          property_id: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          description?: string | null
          id?: string
          label?: string
          level?: number
          position?: number
          property_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "floors_property_id_fkey"
            columns: ["property_id"]
            isOneToOne: false
            referencedRelation: "properties"
            referencedColumns: ["id"]
          },
        ]
      },
      referral_first_booking_events: {
        Row: {
          booking_id: string
          created_at: string
          first_successful_at: string
          id: string
          referral_id: string
          referred_user_id: string
          referrer_user_id: string
        }
        Insert: {
          booking_id: string
          created_at?: string
          first_successful_at?: string
          id?: string
          referral_id: string
          referred_user_id: string
          referrer_user_id: string
        }
        Update: {
          booking_id?: string
          created_at?: string
          first_successful_at?: string
          id?: string
          referral_id?: string
          referred_user_id?: string
          referrer_user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "referral_first_booking_events_booking_id_fkey"
            columns: ["booking_id"]
            isOneToOne: true
            referencedRelation: "bookings"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "referral_first_booking_events_referral_id_fkey"
            columns: ["referral_id"]
            isOneToOne: true
            referencedRelation: "referrals"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "referral_first_booking_events_referred_user_id_fkey"
            columns: ["referred_user_id"]
            isOneToOne: true
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "referral_first_booking_events_referrer_user_id_fkey"
            columns: ["referrer_user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      v_duplicate_provider_refs: {
        Row: {
          payment_attempt_ids: string[] | null
          provider_tx_ref: string | null
          success_count: number | null
        }
        ComputedFields: never
        Relationships: []
      }
      v_financial_reconciliation_summary: {
        Row: {
          allocation_transaction_id: string | null
          amount_difference: number | null
          attempt_amount: number | null
          attempt_currency: string | null
          booking_id: string | null
          booking_reference: string | null
          booking_status: Database["public"]["Enums"]["booking_status"] | null
          booking_total: number | null
          internal_reference: string | null
          ledger_has_payment_received: boolean | null
          payment_attempt_id: string | null
          payment_status: Database["public"]["Enums"]["payment_status"] | null
          provider_tx_ref: string | null
          provider_verified_at: string | null
          reconciliation_status:
            | Database["public"]["Enums"]["reconciliation_status"]
            | null
        }
        ComputedFields: never
        Relationships: [
          {
            foreignKeyName: "payment_attempts_booking_id_fkey"
            columns: ["booking_id"]
            isOneToOne: false
            referencedRelation: "bookings"
            referencedColumns: ["id"]
          },
        ]
      }
      v_refunds_exceeding_captured: {
        Row: {
          booking_id: string | null
          booking_reference: string | null
          overrefund_amount: number | null
          total_captured: number | null
          total_refunded: number | null
        }
        ComputedFields: never
        Relationships: [
          {
            foreignKeyName: "refunds_booking_id_fkey"
            columns: ["booking_id"]
            isOneToOne: false
            referencedRelation: "bookings"
            referencedColumns: ["id"]
          },
        ]
      }
      v_unbalanced_journals: {
        Row: {
          currency: string | null
          imbalance: number | null
          total_credits: number | null
          total_debits: number | null
          transaction_id: string | null
        }
        ComputedFields: never
        Relationships: []
      }
    }
    Functions: {
      assign_verification_cases: {
        Args: { p_case_ids: string[]; p_reviewer_id: string | null; p_note?: string | null }
        Returns: number
      }
      list_verification_reviewers: {
        Args: { p_entity_type: Database["public"]["Enums"]["verification_entity_type"] }
        Returns: { id: string; first_name: string; last_name: string; email: string }[]
      }
      ensure_property_verification_case: {
        Args: { p_property_id: string }
        Returns: string
      }
      bulk_create_property_inventory: {
        Args: { p_floors: Json; p_property_id: string }
        Returns: Json
      }

      set_property_homepage_promotion: {
        Args: {
          p_property_id: string
          p_enabled: boolean
          p_starts_at?: string | null
          p_ends_at?: string | null
          p_priority?: number
        }
        Returns: string | null
      }
      accept_admin_invitation: {
        Args: {
          p_correlation_id?: string
          p_invitation_id: string
          p_user_agent?: string
        }
        Returns: string
      }
      accept_assignment: { Args: { p_assignment_id: string }; Returns: string }
      activate_scheduled_config: {
        Args: { p_version_id: string }
        Returns: undefined
      }
      add_risk_note: {
        Args: {
          p_body: string
          p_flag_id: string
          p_visibility?: Database["public"]["Enums"]["risk_note_visibility"]
        }
        Returns: string
      }
      add_ticket_message: {
        Args: {
          p_body: string
          p_ticket_id: string
          p_visibility?: Database["public"]["Enums"]["ticket_message_visibility"]
        }
        Returns: string
      }
      allocate_booking_finances: {
        Args: { p_booking_id: string }
        Returns: string
      }
      approve_config_version: {
        Args: { p_version_id: string }
        Returns: undefined
      }
      approve_payout_request:
        | { Args: { p_payout_id: string }; Returns: string }
        | {
            Args: {
              p_correlation_id?: string
              p_payout_id: string
              p_user_agent?: string
            }
            Returns: string
          }
      approve_property_agent_assignment: {
        Args: { p_assignment_id: string }
        Returns: string
      }
      approve_refund_request:
        | { Args: { p_reason: string; p_refund_id: string }; Returns: string }
        | {
            Args: {
              p_correlation_id?: string
              p_reason: string
              p_refund_id: string
              p_user_agent?: string
            }
            Returns: string
          }
      approve_verification_case_atomic: {
        Args: { p_case_id: string; p_decision_notes?: string }
        Returns: undefined
      }
      assign_maintenance_request: {
        Args: {
          p_assigned_agent_profile_id: string
          p_assignment_note?: string
          p_request_id: string
        }
        Returns: string
      }
      assign_marketplace_role: {
        Args: { p_profile_id: string; p_user_meta: Json }
        Returns: undefined
      }
      assign_role:
        | {
            Args: {
              p_reason: string
              p_role_name: string
              p_target_user: string
            }
            Returns: string
          }
        | {
            Args: {
              p_correlation_id?: string
              p_reason: string
              p_role_name: string
              p_target_user: string
              p_user_agent?: string
            }
            Returns: string
          }
      assign_ticket: {
        Args: { p_assigned_to: string; p_reason?: string; p_ticket_id: string }
        Returns: undefined
      }
      calculate_booking_cost: {
        Args: {
          p_check_in?: string
          p_check_out?: string
          p_rental_period?: Database["public"]["Enums"]["rental_period"]
          p_student_id?: string
          p_unit_id: string
        }
        Returns: {
          caution_fee_kobo: number
          currency: string
          fee_rule_version: string
          finding_fee_kobo: number
          finding_fee_rate_pct: number
          legal_fee_kobo: number
          referrer_user_id: string
          rent_kobo: number
          rental_period: Database["public"]["Enums"]["rental_period"]
          service_fee_kobo: number
          service_fee_rate_pct: number
          total_kobo: number
        }[]
      }
      can_access_booking: {
        Args: { p_booking_id?: string; p_user_id?: string }
        Returns: boolean
      }
      can_access_conversation: {
        Args: { p_conversation_id?: string; p_user_id?: string }
        Returns: boolean
      }
      can_access_financial_record: {
        Args: { p_record_id?: string; p_user_id?: string }
        Returns: boolean
      }
      can_manage_property: {
        Args: { p_property_id: string; p_user: string }
        Returns: boolean
      }
      can_register_verification_document: {
        Args: {
          p_case_id: string
          p_storage_path: string
          p_uploaded_by: string
        }
        Returns: boolean
      }
      cancel_account_deletion: {
        Args: { p_cancelled_reason?: string }
        Returns: string
      }
      cancel_booking: {
        Args: { p_booking_id: string; p_reason: string }
        Returns: string
      }
      cancel_booking_system: {
        Args: { p_booking_id: string; p_reason: string; p_source?: string }
        Returns: string
      }
      cancel_payout_request: {
        Args: { p_payout_id: string; p_reason: string }
        Returns: string
      }
      change_risk_flag_status: {
        Args: {
          p_assigned_to?: string
          p_flag_id: string
          p_new_status: Database["public"]["Enums"]["risk_flag_status"]
          p_reason?: string
        }
        Returns: undefined
      }
      change_ticket_status: {
        Args: {
          p_new_status: Database["public"]["Enums"]["ticket_status"]
          p_reason?: string
          p_ticket_id: string
        }
        Returns: undefined
      }
      claim_outbox_events: {
        Args: { p_lease_seconds?: number; p_limit?: number }
        Returns: {
          attempt_count: number
          event_type: string
          id: string
          payload: Json
          recipient_id: string
          resource_id: string
          resource_type: string
        }[]
      }
      claim_paystack_webhook: {
        Args: { p_event_type: string; p_raw_payload: Json; p_reference: string }
        Returns: {
          claimed: boolean
          event_id: string
        }[]
      }
      prepare_payout_transfer: {
        Args: { p_actor_user_id: string; p_payout_id: string }
        Returns: {
          amount_kobo: number
          attempt_id: string
          attempt_status: string
          currency: string
          recipient_code: string
          transfer_reference: string
        }[]
      }
      record_payout_transfer_result: {
        Args: {
          p_actor_user_id?: string | null
          p_attempt_id: string
          p_provider_data: Json
          p_provider_status: string
        }
        Returns: string
      }
      complete_outbox_event: {
        Args: { p_event_id: string }
        Returns: undefined
      }
      create_agent_conversation: {
        Args: {
          p_property_id: string
          p_student_id: string
          p_subject?: string
        }
        Returns: string
      }
      create_booking: {
        Args: {
          p_check_in: string
          p_check_out: string
          p_hold_minutes?: number
          p_idempotency_key?: string
          p_property_id: string
          p_rental_period?: Database["public"]["Enums"]["rental_period"]
          p_request_hash?: string
          p_unit_id: string
        }
        Returns: string
      }
      create_config_draft: {
        Args: {
          p_change_reason: string
          p_config_key: string
          p_effective_from?: string
          p_value: Json
        }
        Returns: string
      }
      create_conversation: {
        Args: { p_property_id: string; p_subject?: string }
        Returns: string
      }
      create_payment_attempt: {
        Args: { p_booking_id: string }
        Returns: {
          amount_kobo: number
          attempt_id: string
          currency: string
          reference: string
          student_email: string
        }[]
      }
      create_property_agent_assignment: {
        Args: {
          p_agent_user_id: string
          p_expires_at: string
          p_property_id: string
          p_scope: Database["public"]["Enums"]["assignment_scope"]
          p_starts_at: string
        }
        Returns: string
      }
      create_property_with_ownership: {
        Args: {
          p_address?: string
          p_city_id?: string
          p_contact_phone?: string
          p_description?: string
          p_house_rules?: string
          p_name: string
          p_neighbourhood_id?: string
          p_property_type: Database["public"]["Enums"]["property_type"]
          p_state_id?: string
          p_university_id?: string
        }
        Returns: string
      }
      create_risk_flag: {
        Args: {
          p_category: Database["public"]["Enums"]["risk_flag_category"]
          p_description: string
          p_evidence?: Json
          p_severity: Database["public"]["Enums"]["risk_severity"]
          p_subject_id?: string
          p_subject_type: string
          p_title: string
        }
        Returns: string
      }
      create_ticket: {
        Args: {
          p_booking_id?: string
          p_category: Database["public"]["Enums"]["ticket_category"]
          p_description: string
          p_payment_attempt_id?: string
          p_priority?: Database["public"]["Enums"]["ticket_priority"]
          p_property_id?: string
          p_requester_role?: string
          p_review_id?: string
          p_subject: string
          p_verification_case_id?: string
        }
        Returns: string
      }
      decide_verification_case_atomic: {
        Args: {
          p_case_id: string
          p_decision: Database["public"]["Enums"]["verification_decision"]
          p_decision_notes?: string
        }
        Returns: Database["public"]["Enums"]["verification_status"]
      }
      decide_verification_document: {
        Args: { p_case_id: string; p_document_id: string; p_decision: string; p_reason?: string | null }
        Returns: Database["public"]["Tables"]["verification_documents"]["Row"]
      }
      edit_review: {
        Args: {
          p_body?: string
          p_rating?: number
          p_review_id: string
          p_title?: string
        }
        Returns: undefined
      }
      expire_hold: { Args: { p_booking_id: string }; Returns: string }
      expire_holds_batch: { Args: { p_limit?: number }; Returns: number }
      expire_overlapping_holds_for_unit: {
        Args: { p_check_in: string; p_check_out: string; p_unit_id: string }
        Returns: number
      }
      fail_outbox_event: {
        Args: {
          p_error_message: string
          p_event_id: string
          p_max_attempts?: number
        }
        Returns: undefined
      }
      get_active_config_value: { Args: { p_config_key: string }; Returns: Json }
      get_booking_pricing: {
        Args: {
          p_check_in?: string
          p_check_out?: string
          p_rental_period?: Database["public"]["Enums"]["rental_period"]
          p_student_id?: string
          p_unit_id: string
        }
        Returns: {
          caution_fee_kobo: number
          currency: string
          fee_rule_version: string
          finding_fee_kobo: number
          finding_fee_rate_pct: number
          legal_fee_kobo: number
          referrer_user_id: string
          rent_kobo: number
          rental_period: Database["public"]["Enums"]["rental_period"]
          service_fee_kobo: number
          service_fee_rate_pct: number
          total_kobo: number
        }[]
      }
      get_effective_agent_assignment_permissions: {
        Args: { p_assignment_ids: string[] }
        Returns: {
          assignment_id: string
          granted_at: string
          permission_code: string
        }[]
      }
      get_property_review_aggregate: {
        Args: { p_property_id: string }
        Returns: {
          avg_rating: number
          review_count: number
        }[]
      }
      get_public_review_aggregate: {
        Args: { p_property_id?: string }
        Returns: {
          avg_rating: number
          review_count: number
        }[]
      }
      get_referrer_ledger_entries: {
        Args: { p_limit?: number }
        Returns: {
          account_code: string
          booking_id: string
          created_at: string
          credit_kobo: number
          currency: string
          debit_kobo: number
          description: string
          effective_at: string
          entry_type: string
          id: string
        }[]
      }
      get_user_balance: {
        Args: {
          p_party_type: Database["public"]["Enums"]["payout_party_type"]
          p_user_id: string
        }
        Returns: {
          approved_payout_kobo: number
          available_kobo: number
          gross_allocated_kobo: number
          paid_kobo: number
          pending_payout_kobo: number
        }[]
      }
      has_active_assignment: {
        Args: { p_property_id: string; p_user: string }
        Returns: boolean
      }
      has_agent_assignment_permission: {
        Args: {
          p_permission_code: string
          p_property_id: string
          p_user: string
        }
        Returns: boolean
      }
      has_permission: {
        Args: { p_permission?: string; p_user?: string }
        Returns: boolean
      }
      has_prior_qualifying_booking: {
        Args: { p_property_id: string; p_student_id: string }
        Returns: boolean
      }
      has_required_verification_documents:
        | {
            Args: { p_case_id: string; p_entity_type: string }
            Returns: boolean
          }
        | {
            Args: {
              p_case_id: string
              p_entity_type: Database["public"]["Enums"]["verification_entity_type"]
            }
            Returns: boolean
          }
      has_role: { Args: { p_role?: string; p_user?: string }; Returns: boolean }
      has_verified_mfa: { Args: { p_user?: string }; Returns: boolean }
      is_account_active: { Args: { p_user?: string }; Returns: boolean }
      is_authorized_admin: {
        Args: { p_permission?: string; p_user_id?: string }
        Returns: boolean
      }
      is_ticket_participant: {
        Args: { p_ticket_id: string; p_user: string }
        Returns: boolean
      }
      is_verified: {
        Args: { p_type: string; p_user: string }
        Returns: boolean
      }
      issue_admin_invitation: {
        Args: {
          p_correlation_id?: string
          p_expires_after_days?: number
          p_invitee_email: string
          p_reason: string
          p_role_name: string
          p_user_agent?: string
        }
        Returns: string
      }
      landlord_check_in: { Args: { p_booking_id: string }; Returns: string }
      landlord_check_out: { Args: { p_booking_id: string }; Returns: string }
      log_audit_event: {
        Args: {
          p_action: string
          p_actor_user_id?: string
          p_correlation_id?: string
          p_metadata?: Json
          p_resource_id?: string
          p_resource_type?: string
          p_severity?: Database["public"]["Enums"]["audit_severity"]
          p_user_agent?: string
        }
        Returns: string
      }
      log_security_event: {
        Args: {
          p_actor_type?: string
          p_actor_user_id?: string
          p_category: Database["public"]["Enums"]["security_event_category"]
          p_correlation_id?: string
          p_description: string
          p_ip_address?: unknown
          p_metadata?: Json
          p_outcome?: Database["public"]["Enums"]["security_event_outcome"]
          p_resource_id?: string
          p_resource_type?: string
          p_severity?: Database["public"]["Enums"]["audit_severity"]
          p_user_agent?: string
        }
        Returns: string
      }
      mark_conversation_read: {
        Args: { p_conversation_id: string }
        Returns: undefined
      }
      mark_message_delivered: {
        Args: { p_message_id: string }
        Returns: undefined
      }
      mark_message_read: { Args: { p_message_id: string }; Returns: undefined }
      moderate_review: {
        Args: {
          p_new_status: Database["public"]["Enums"]["review_status"]
          p_reason: string
          p_review_id: string
        }
        Returns: undefined
      }
      owns_property: {
        Args: { p_property_id: string; p_user: string }
        Returns: boolean
      }
      process_verified_payment: {
        Args: { p_attempt_id: string; p_provider_data: Json }
        Returns: string
      }
      reconcile_pending_image_deletions: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      record_payment_failure: {
        Args: {
          p_attempt_id: string
          p_failure_reason: string
          p_provider_data?: Json
        }
        Returns: string
      }
      record_security_event_disposition: {
        Args: {
          p_disposition: string
          p_note: string
          p_original_event_id: string
        }
        Returns: string
      }
      recover_stalled_outbox_events: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      register_ticket_attachment: {
        Args: {
          p_content_type: string
          p_file_name: string
          p_size_bytes: number
          p_storage_path: string
          p_ticket_id: string
        }
        Returns: string
      }
      reject_assignment: {
        Args: { p_assignment_id: string; p_reason: string }
        Returns: string
      }
      reject_config_version: {
        Args: { p_rejection_reason: string; p_version_id: string }
        Returns: undefined
      }
      reject_payout_request:
        | { Args: { p_payout_id: string; p_reason: string }; Returns: string }
        | {
            Args: {
              p_correlation_id?: string
              p_payout_id: string
              p_reason: string
              p_user_agent?: string
            }
            Returns: string
          }
      reject_refund_request:
        | { Args: { p_reason: string; p_refund_id: string }; Returns: string }
        | {
            Args: {
              p_correlation_id?: string
              p_reason: string
              p_refund_id: string
              p_user_agent?: string
            }
            Returns: string
          }
      reject_verification_case: {
        Args: {
          p_case_id: string
          p_decision: Database["public"]["Enums"]["verification_decision"]
          p_decision_notes?: string
        }
        Returns: undefined
      }
      replace_agent_assignment_permissions: {
        Args: { p_assignment_id: string; p_permission_codes?: string[] }
        Returns: {
          granted_at: string
          permission_code: string
        }[]
      }
      report_review: {
        Args: { p_reason: string; p_review_id: string }
        Returns: string
      }
      request_account_deletion: { Args: { p_reason: string }; Returns: string }
      request_payout: {
        Args: {
          p_amount_kobo: number
          p_bank_account_ref?: string
          p_notes?: string
          p_party_type: Database["public"]["Enums"]["payout_party_type"]
        }
        Returns: string
      }
      resolve_review_report: {
        Args: {
          p_report_id: string
          p_resolution_note?: string
          p_status: Database["public"]["Enums"]["review_report_status"]
        }
        Returns: undefined
      }
      respond_to_review: {
        Args: { p_body: string; p_review_id: string }
        Returns: string
      }
      resubmit_verification_case: {
        Args: { p_case_id: string }
        Returns: string
      }
      revoke_admin_invitation: {
        Args: {
          p_correlation_id?: string
          p_invitation_id: string
          p_reason: string
          p_user_agent?: string
        }
        Returns: string
      }
      revoke_property_agent_assignment: {
        Args: { p_assignment_id: string; p_reason?: string }
        Returns: string
      }
      revoke_role: {
        Args: { p_reason: string; p_role_name: string; p_target_user: string }
        Returns: string
      }
      revoke_user_permission: {
        Args: {
          p_correlation_id?: string
          p_permission_code: string
          p_reason: string
          p_target_user_id: string
          p_user_agent?: string
        }
        Returns: string
      }
      run_financial_reconciliation: {
        Args: Record<PropertyKey, never>
        Returns: {
          issue_count: number
          issue_type: string
          sample_detail: Json
        }[]
      }
      run_retention_dry_run: {
        Args: { p_initiated_by?: string }
        Returns: {
          p_data_category: string
          p_policy_id: string
          p_records_affected: number
          p_records_examined: number
          p_status: string
        }[]
      }
      scan_risk_indicators: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      self_profile_id: { Args: Record<PropertyKey, never>; Returns: string }
      send_message: {
        Args: { p_body: string; p_conversation_id: string }
        Returns: string
      }
      submit_config_for_approval: {
        Args: { p_version_id: string }
        Returns: undefined
      }
      submit_property_for_verification: {
        Args: { p_property_id: string }
        Returns: string
      }
      submit_review: {
        Args: {
          p_body?: string
          p_booking_id: string
          p_property_id: string
          p_rating: number
          p_title?: string
        }
        Returns: string
      }
      start_verification_case_review: {
        Args: { p_case_id: string }
        Returns: Database["public"]["Enums"]["verification_status"]
      }
      submit_verification_case: { Args: { p_case_id: string }; Returns: string }
      transfer_property_ownership: {
        Args: {
          p_correlation_id?: string
          p_current_owner_id: string
          p_new_owner_id: string
          p_property_id: string
          p_reason?: string
          p_share?: number
          p_user_agent?: string
        }
        Returns: string
      }
      transition_maintenance_request: {
        Args: {
          p_message: string
          p_request_id: string
          p_to_status: string
          p_visibility?: string
        }
        Returns: undefined
      }
      transition_property_inspection: {
        Args: {
          p_inspection_id: string
          p_outcome?: string
          p_to_status: string
        }
        Returns: undefined
      }
      transition_property_team_task: {
        Args: { p_message: string; p_task_id: string; p_to_status: string }
        Returns: undefined
      }
      transition_tenant_complaint: {
        Args: {
          p_complaint_id: string
          p_message: string
          p_to_status: string
          p_visibility?: string
        }
        Returns: undefined
      }
    }
    Enums: {
      account_status:
        | "pending_verification"
        | "active"
        | "suspended"
        | "deactivated"
        | "banned"
      account_type: "asset" | "liability" | "revenue" | "expense" | "equity"
      admin_action_category:
        | "role_assignment"
        | "role_revocation"
        | "property_ownership_change"
        | "agent_delegation"
        | "agent_revocation"
        | "payout_approval"
        | "refund_approval"
        | "config_change"
        | "verification_decision"
        | "risk_action"
        | "invitation"
      admin_approval_decision: "pending" | "approved" | "rejected" | "withdrawn"
      admin_invitation_status:
        | "pending"
        | "accepted"
        | "rejected"
        | "revoked"
        | "expired"
      assignment_scope:
        | "listing_agent"
        | "property_manager"
        | "full_authorized_manager"
      assignment_status:
        | "pending"
        | "approved"
        | "rejected"
        | "expired"
        | "revoked"
      audit_event_type:
        | "user.login"
        | "user.logout"
        | "user.profile_update"
        | "user.password_change"
        | "user.preferences_update"
        | "user.account_deletion_requested"
        | "role.assigned"
        | "role.revoked"
        | "account.suspended"
        | "account.reinstated"
        | "account.banned"
        | "verification.submitted"
        | "verification.approved"
        | "verification.rejected"
        | "property.created"
        | "property.updated"
        | "property.published"
        | "property.suspended"
        | "ownership.created"
        | "ownership.transferred"
        | "assignment.created"
        | "assignment.approved"
        | "assignment.revoked"
        | "payment.initiated"
        | "payment.confirmed"
        | "payment.failed"
        | "refund.requested"
        | "refund.approved"
        | "refund.processed"
        | "payout.requested"
        | "payout.approved"
        | "payout.processed"
        | "permission.granted"
        | "permission.revoked"
        | "booking.created"
        | "booking.cancelled"
        | "booking.checked_in"
        | "booking.checked_out"
        | "hold.created"
        | "hold.expired"
        | "payment.attempt_created"
        | "payment.initialized"
        | "payment.success"
        | "payment.late_success"
        | "payment.mismatch"
        | "finance.allocated"
        | "finance.payout_requested"
        | "finance.payout_approved"
        | "finance.payout_rejected"
        | "finance.payout_cancelled"
        | "finance.reconciliation_exception"
        | "message.sent"
        | "review.submitted"
        | "review.responded"
        | "review.reported"
        | "review.moderated"
        | "support.ticket.created"
        | "support.ticket.assigned"
        | "support.ticket.reassigned"
        | "support.ticket.responded"
        | "support.ticket.escalated"
        | "support.ticket.resolved"
        | "support.ticket.reopened"
        | "support.ticket.closed"
        | "support.ticket.note_added"
        | "risk.flag.created"
        | "risk.flag.investigated"
        | "risk.flag.escalated"
        | "risk.flag.resolved"
        | "risk.flag.dismissed"
        | "config.draft_created"
        | "config.submitted"
        | "config.approved"
        | "config.rejected"
        | "config.activated"
        | "config.retired"
        | "user.avatar_update"
      audit_severity: "info" | "warning" | "critical"
      booking_status:
        | "draft"
        | "pending_payment"
        | "payment_processing"
        | "confirmed"
        | "checked_in"
        | "occupied"
        | "checked_out"
        | "completed"
        | "cancelled"
        | "expired"
      booking_status_source:
        | "student_api"
        | "landlord_api"
        | "agent_api"
        | "system"
        | "rpc"
      cancellation_actor_type: "user" | "system"
      config_category:
        | "financial"
        | "booking"
        | "platform"
        | "notification"
        | "operational"
        | "feature_flag"
      config_status:
        | "draft"
        | "pending_approval"
        | "approved"
        | "active"
        | "retired"
        | "rejected"
      config_value_type: "number" | "integer" | "string" | "boolean" | "json"
      conversation_type: "student_landlord" | "student_agent"
      ledger_entry_type:
        | "payment_received"
        | "booking_allocation"
        | "service_fee_revenue"
        | "finding_fee_attribution"
        | "landlord_payable"
        | "referrer_payable"
        | "caution_fee_liability"
        | "legal_fee_allocation"
        | "payout_request"
        | "payout_approval"
        | "payout_rejection"
        | "payout_execution"
        | "reversal"
        | "adjustment"
        | "refund_liability"
        | "correction"
      media_deletion_status: "active" | "pending_deletion"
      media_type: "image" | "video" | "panorama"
      message_status: "sent" | "delivered" | "read"
      outbox_status: "pending" | "processing" | "delivered" | "failed"
      payment_status:
        | "initialized"
        | "pending"
        | "processing"
        | "success"
        | "failed"
        | "abandoned"
        | "reversed"
      payout_party_type: "landlord" | "referrer"
      payout_status:
        | "pending"
        | "approved"
        | "rejected"
        | "cancelled"
        | "executed"
      property_document_type:
        | "ownership"
        | "management_authority"
        | "incorporation"
        | "tax_clearance"
        | "inspection_report"
        | "other"
      property_status:
        | "draft"
        | "pending_verification"
        | "verified"
        | "rejected"
        | "published"
        | "unpublished"
        | "archived"
        | "suspended"
      property_type:
        | "hostel_block"
        | "apartment_building"
        | "terrace_house"
        | "detached_house"
        | "self_contain_block"
        | "shared_house"
      reconciliation_status:
        | "ok"
        | "amount_mismatch"
        | "currency_mismatch"
        | "late_payment"
        | "unit_unavailable"
        | "duplicate_success"
        | "unknown_reference"
        | "provider_verification_failed"
      referral_attribution_source:
        | "registration_link"
        | "manual_attribution"
        | "admin_attribution"
      referral_status: "pending" | "qualified" | "disqualified" | "locked"
      rental_period: "annual" | "quarterly" | "semester" | "monthly"
      retention_action: "archive" | "anonymize" | "delete"
      retention_run_mode: "dry_run" | "execute"
      retention_run_status:
        | "pending"
        | "running"
        | "completed"
        | "failed"
        | "blocked"
      review_report_status: "pending" | "reviewed" | "dismissed" | "actioned"
      review_status: "draft" | "published" | "hidden" | "removed"
      risk_flag_category:
        | "payment_failure"
        | "duplicate_payment"
        | "amount_mismatch"
        | "booking_anomaly"
        | "payout_anomaly"
        | "verification_failure"
        | "reconciliation_anomaly"
        | "support_complaint"
        | "unusual_activity"
        | "other"
      risk_flag_status:
        | "open"
        | "investigating"
        | "escalated"
        | "resolved"
        | "dismissed"
      risk_note_visibility: "public" | "internal"
      risk_severity: "low" | "medium" | "high" | "critical"
      role_assignment_status: "pending" | "active" | "revoked"
      security_event_category:
        | "unauthorized_rpc"
        | "rls_denial"
        | "cross_user_access"
        | "cross_property_access"
        | "privilege_escalation"
        | "invalid_admin_approval"
        | "payment_callback_replay"
        | "duplicate_financial_transaction"
        | "repeated_verification_failure"
        | "unauthorized_document_access"
        | "sensitive_record_modification"
        | "suspicious_authentication"
        | "other"
      security_event_outcome: "blocked" | "allowed" | "system" | "investigating"
      ticket_category:
        | "account_access"
        | "property_listing"
        | "booking_reservation"
        | "payment_enquiry"
        | "refund_enquiry"
        | "verification"
        | "safety_urgent"
        | "technical_issue"
        | "general_enquiry"
      ticket_message_visibility: "public" | "internal"
      ticket_priority: "low" | "normal" | "high" | "urgent"
      ticket_status:
        | "open"
        | "assigned"
        | "in_progress"
        | "waiting_for_user"
        | "escalated"
        | "resolved"
        | "closed"
        | "reopened"
      unit_status:
        | "available"
        | "held"
        | "occupied"
        | "maintenance"
        | "off_market"
      unit_type:
        | "single_room"
        | "self_contain"
        | "shared_room"
        | "bed_space"
        | "apartment"
        | "studio"
      university_type: "federal" | "state" | "private"
      verification_decision:
        | "approved"
        | "rejected"
        | "resubmission_required"
        | "additional_documents_required"
      verification_entity_type: "student" | "landlord" | "agent" | "property"
      verification_evidence_type:
        | "identity"
        | "address"
        | "ownership"
        | "management_authority"
        | "incorporation"
        | "tax_clearance"
        | "inspection_report"
        | "student_id"
      verification_status:
        | "not_submitted"
        | "pending"
        | "under_review"
        | "approved"
        | "rejected"
        | "resubmission_required"
        | "expired"
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {
      account_status: [
        "pending_verification",
        "active",
        "suspended",
        "deactivated",
        "banned",
      ],
      account_type: ["asset", "liability", "revenue", "expense", "equity"],
      admin_action_category: [
        "role_assignment",
        "role_revocation",
        "property_ownership_change",
        "agent_delegation",
        "agent_revocation",
        "payout_approval",
        "refund_approval",
        "config_change",
        "verification_decision",
        "risk_action",
        "invitation",
      ],
      admin_approval_decision: ["pending", "approved", "rejected", "withdrawn"],
      admin_invitation_status: [
        "pending",
        "accepted",
        "rejected",
        "revoked",
        "expired",
      ],
      assignment_scope: [
        "listing_agent",
        "property_manager",
        "full_authorized_manager",
      ],
      assignment_status: [
        "pending",
        "approved",
        "rejected",
        "expired",
        "revoked",
      ],
      audit_event_type: [
        "user.login",
        "user.logout",
        "user.profile_update",
        "user.password_change",
        "user.preferences_update",
        "user.account_deletion_requested",
        "role.assigned",
        "role.revoked",
        "account.suspended",
        "account.reinstated",
        "account.banned",
        "verification.submitted",
        "verification.approved",
        "verification.rejected",
        "property.created",
        "property.updated",
        "property.published",
        "property.suspended",
        "ownership.created",
        "ownership.transferred",
        "assignment.created",
        "assignment.approved",
        "assignment.revoked",
        "payment.initiated",
        "payment.confirmed",
        "payment.failed",
        "refund.requested",
        "refund.approved",
        "refund.processed",
        "payout.requested",
        "payout.approved",
        "payout.processed",
        "permission.granted",
        "permission.revoked",
        "booking.created",
        "booking.cancelled",
        "booking.checked_in",
        "booking.checked_out",
        "hold.created",
        "hold.expired",
        "payment.attempt_created",
        "payment.initialized",
        "payment.success",
        "payment.late_success",
        "payment.mismatch",
        "finance.allocated",
        "finance.payout_requested",
        "finance.payout_approved",
        "finance.payout_rejected",
        "finance.payout_cancelled",
        "finance.reconciliation_exception",
        "message.sent",
        "review.submitted",
        "review.responded",
        "review.reported",
        "review.moderated",
        "support.ticket.created",
        "support.ticket.assigned",
        "support.ticket.reassigned",
        "support.ticket.responded",
        "support.ticket.escalated",
        "support.ticket.resolved",
        "support.ticket.reopened",
        "support.ticket.closed",
        "support.ticket.note_added",
        "risk.flag.created",
        "risk.flag.investigated",
        "risk.flag.escalated",
        "risk.flag.resolved",
        "risk.flag.dismissed",
        "config.draft_created",
        "config.submitted",
        "config.approved",
        "config.rejected",
        "config.activated",
        "config.retired",
        "user.avatar_update",
      ],
      audit_severity: ["info", "warning", "critical"],
      booking_status: [
        "draft",
        "pending_payment",
        "payment_processing",
        "confirmed",
        "checked_in",
        "occupied",
        "checked_out",
        "completed",
        "cancelled",
        "expired",
      ],
      booking_status_source: [
        "student_api",
        "landlord_api",
        "agent_api",
        "system",
        "rpc",
      ],
      cancellation_actor_type: ["user", "system"],
      config_category: [
        "financial",
        "booking",
        "platform",
        "notification",
        "operational",
        "feature_flag",
      ],
      config_status: [
        "draft",
        "pending_approval",
        "approved",
        "active",
        "retired",
        "rejected",
      ],
      config_value_type: ["number", "integer", "string", "boolean", "json"],
      conversation_type: ["student_landlord", "student_agent"],
      ledger_entry_type: [
        "payment_received",
        "booking_allocation",
        "service_fee_revenue",
        "finding_fee_attribution",
        "landlord_payable",
        "referrer_payable",
        "caution_fee_liability",
        "legal_fee_allocation",
        "payout_request",
        "payout_approval",
        "payout_rejection",
        "payout_execution",
        "reversal",
        "adjustment",
        "refund_liability",
        "correction",
      ],
      media_deletion_status: ["active", "pending_deletion"],
      media_type: ["image", "video", "panorama"],
      message_status: ["sent", "delivered", "read"],
      outbox_status: ["pending", "processing", "delivered", "failed"],
      payment_status: [
        "initialized",
        "pending",
        "processing",
        "success",
        "failed",
        "abandoned",
        "reversed",
      ],
      payout_party_type: ["landlord", "referrer"],
      payout_status: [
        "pending",
        "approved",
        "rejected",
        "cancelled",
        "executed",
      ],
      property_document_type: [
        "ownership",
        "management_authority",
        "incorporation",
        "tax_clearance",
        "inspection_report",
        "other",
      ],
      property_status: [
        "draft",
        "pending_verification",
        "verified",
        "rejected",
        "published",
        "unpublished",
        "archived",
        "suspended",
      ],
      property_type: [
        "hostel_block",
        "apartment_building",
        "terrace_house",
        "detached_house",
        "self_contain_block",
        "shared_house",
      ],
      reconciliation_status: [
        "ok",
        "amount_mismatch",
        "currency_mismatch",
        "late_payment",
        "unit_unavailable",
        "duplicate_success",
        "unknown_reference",
        "provider_verification_failed",
      ],
      referral_attribution_source: [
        "registration_link",
        "manual_attribution",
        "admin_attribution",
      ],
      referral_status: ["pending", "qualified", "disqualified", "locked"],
      rental_period: ["annual", "quarterly", "semester", "monthly"],
      retention_action: ["archive", "anonymize", "delete"],
      retention_run_mode: ["dry_run", "execute"],
      retention_run_status: [
        "pending",
        "running",
        "completed",
        "failed",
        "blocked",
      ],
      review_report_status: ["pending", "reviewed", "dismissed", "actioned"],
      review_status: ["draft", "published", "hidden", "removed"],
      risk_flag_category: [
        "payment_failure",
        "duplicate_payment",
        "amount_mismatch",
        "booking_anomaly",
        "payout_anomaly",
        "verification_failure",
        "reconciliation_anomaly",
        "support_complaint",
        "unusual_activity",
        "other",
      ],
      risk_flag_status: [
        "open",
        "investigating",
        "escalated",
        "resolved",
        "dismissed",
      ],
      risk_note_visibility: ["public", "internal"],
      risk_severity: ["low", "medium", "high", "critical"],
      role_assignment_status: ["pending", "active", "revoked"],
      security_event_category: [
        "unauthorized_rpc",
        "rls_denial",
        "cross_user_access",
        "cross_property_access",
        "privilege_escalation",
        "invalid_admin_approval",
        "payment_callback_replay",
        "duplicate_financial_transaction",
        "repeated_verification_failure",
        "unauthorized_document_access",
        "sensitive_record_modification",
        "suspicious_authentication",
        "other",
      ],
      security_event_outcome: ["blocked", "allowed", "system", "investigating"],
      ticket_category: [
        "account_access",
        "property_listing",
        "booking_reservation",
        "payment_enquiry",
        "refund_enquiry",
        "verification",
        "safety_urgent",
        "technical_issue",
        "general_enquiry",
      ],
      ticket_message_visibility: ["public", "internal"],
      ticket_priority: ["low", "normal", "high", "urgent"],
      ticket_status: [
        "open",
        "assigned",
        "in_progress",
        "waiting_for_user",
        "escalated",
        "resolved",
        "closed",
        "reopened",
      ],
      unit_status: [
        "available",
        "held",
        "occupied",
        "maintenance",
        "off_market",
      ],
      unit_type: [
        "single_room",
        "self_contain",
        "shared_room",
        "bed_space",
        "apartment",
        "studio",
      ],
      university_type: ["federal", "state", "private"],
      verification_decision: [
        "approved",
        "rejected",
        "resubmission_required",
        "additional_documents_required",
      ],
      verification_entity_type: ["student", "landlord", "agent", "property"],
      verification_evidence_type: [
        "identity",
        "address",
        "ownership",
        "management_authority",
        "incorporation",
        "tax_clearance",
        "inspection_report",
        "student_id",
      ],
      verification_status: [
        "not_submitted",
        "pending",
        "under_review",
        "approved",
        "rejected",
        "resubmission_required",
        "expired",
      ],
    },
  },
} as const
