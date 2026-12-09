
export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[]

export type Database = {
  
  "public": {
          Tables: {
            "agent_profiles": {
                  Row: {
                    "agency_name": string | null,"created_at": string,"id": string,"professional_title": string | null,"updated_at": string,"user_id": string,"verification_status": Database["public"]['Enums']["verification_status"],"verified_at": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "agency_name"?: string | null,"created_at"?: string,"id"?: string,"professional_title"?: string | null,"updated_at"?: string,"user_id": string,"verification_status"?: Database["public"]['Enums']["verification_status"],"verified_at"?: string | null
                  }
                  Update: {
                    "agency_name"?: string | null,"created_at"?: string,"id"?: string,"professional_title"?: string | null,"updated_at"?: string,"user_id"?: string,"verification_status"?: Database["public"]['Enums']["verification_status"],"verified_at"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "agent_profiles_user_id_fkey"
      columns: ["user_id"]
isOneToOne: true
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"audit_logs": {
                  Row: {
                    "action": string,"actor_user_id": string | null,"correlation_id": string | null,"created_at": string,"id": string,"ip_address": unknown,"new_value": Json | null,"previous_value": Json | null,"resource_id": string | null,"resource_type": string | null,"severity": Database["public"]['Enums']["audit_severity"],"user_agent": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "action": string,"actor_user_id"?: string | null,"correlation_id"?: string | null,"created_at"?: string,"id"?: string,"ip_address"?: unknown,"new_value"?: Json | null,"previous_value"?: Json | null,"resource_id"?: string | null,"resource_type"?: string | null,"severity"?: Database["public"]['Enums']["audit_severity"],"user_agent"?: string | null
                  }
                  Update: {
                    "action"?: string,"actor_user_id"?: string | null,"correlation_id"?: string | null,"created_at"?: string,"id"?: string,"ip_address"?: unknown,"new_value"?: Json | null,"previous_value"?: Json | null,"resource_id"?: string | null,"resource_type"?: string | null,"severity"?: Database["public"]['Enums']["audit_severity"],"user_agent"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "audit_logs_actor_user_id_fkey"
      columns: ["actor_user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"campuses": {
                  Row: {
                    "city_id": string | null,"id": string,"name": string,"university_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "city_id"?: string | null,"id"?: string,"name": string,"university_id": string
                  }
                  Update: {
                    "city_id"?: string | null,"id"?: string,"name"?: string,"university_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "campuses_city_id_fkey"
      columns: ["city_id"]
isOneToOne: false
      referencedRelation: "cities"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "campuses_university_id_fkey"
      columns: ["university_id"]
isOneToOne: false
      referencedRelation: "universities"
      referencedColumns: ["id"]
    }
                  ]
                },"cities": {
                  Row: {
                    "id": string,"lga_id": string | null,"name": string,"state_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "id"?: string,"lga_id"?: string | null,"name": string,"state_id": string
                  }
                  Update: {
                    "id"?: string,"lga_id"?: string | null,"name"?: string,"state_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "cities_lga_id_fkey"
      columns: ["lga_id"]
isOneToOne: false
      referencedRelation: "lgas"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "cities_state_id_fkey"
      columns: ["state_id"]
isOneToOne: false
      referencedRelation: "states"
      referencedColumns: ["id"]
    }
                  ]
                },"favourites": {
                  Row: {
                    "created_at": string,"id": string,"property_id": string,"unit_id": string | null,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"id"?: string,"property_id": string,"unit_id"?: string | null,"user_id": string
                  }
                  Update: {
                    "created_at"?: string,"id"?: string,"property_id"?: string,"unit_id"?: string | null,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "favourites_property_id_fkey"
      columns: ["property_id"]
isOneToOne: false
      referencedRelation: "properties"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "favourites_unit_id_fkey"
      columns: ["unit_id"]
isOneToOne: false
      referencedRelation: "units"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "favourites_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"landlord_profiles": {
                  Row: {
                    "company_name": string | null,"created_at": string,"id": string,"payouts_enabled": boolean,"updated_at": string,"user_id": string,"verification_status": Database["public"]['Enums']["verification_status"],"verified_at": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "company_name"?: string | null,"created_at"?: string,"id"?: string,"payouts_enabled"?: boolean,"updated_at"?: string,"user_id": string,"verification_status"?: Database["public"]['Enums']["verification_status"],"verified_at"?: string | null
                  }
                  Update: {
                    "company_name"?: string | null,"created_at"?: string,"id"?: string,"payouts_enabled"?: boolean,"updated_at"?: string,"user_id"?: string,"verification_status"?: Database["public"]['Enums']["verification_status"],"verified_at"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "landlord_profiles_user_id_fkey"
      columns: ["user_id"]
isOneToOne: true
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"lgas": {
                  Row: {
                    "id": string,"name": string,"state_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "id"?: string,"name": string,"state_id": string
                  }
                  Update: {
                    "id"?: string,"name"?: string,"state_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "lgas_state_id_fkey"
      columns: ["state_id"]
isOneToOne: false
      referencedRelation: "states"
      referencedColumns: ["id"]
    }
                  ]
                },"neighbourhoods": {
                  Row: {
                    "city_id": string,"id": string,"name": string
                  }
                  ComputedFields: never
                  Insert: {
                    "city_id": string,"id"?: string,"name": string
                  }
                  Update: {
                    "city_id"?: string,"id"?: string,"name"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "neighbourhoods_city_id_fkey"
      columns: ["city_id"]
isOneToOne: false
      referencedRelation: "cities"
      referencedColumns: ["id"]
    }
                  ]
                },"notification_preferences": {
                  Row: {
                    "created_at": string,"email_enabled": boolean,"id": string,"prefs": NonNullable<Json>,"push_enabled": boolean,"sms_enabled": boolean,"updated_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"email_enabled"?: boolean,"id"?: string,"prefs"?: NonNullable<Json>,"push_enabled"?: boolean,"sms_enabled"?: boolean,"updated_at"?: string,"user_id": string
                  }
                  Update: {
                    "created_at"?: string,"email_enabled"?: boolean,"id"?: string,"prefs"?: NonNullable<Json>,"push_enabled"?: boolean,"sms_enabled"?: boolean,"updated_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "notification_preferences_user_id_fkey"
      columns: ["user_id"]
isOneToOne: true
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"notifications": {
                  Row: {
                    "body": string | null,"created_at": string,"data": Json | null,"id": string,"read_at": string | null,"title": string | null,"type": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "body"?: string | null,"created_at"?: string,"data"?: Json | null,"id"?: string,"read_at"?: string | null,"title"?: string | null,"type": string,"user_id": string
                  }
                  Update: {
                    "body"?: string | null,"created_at"?: string,"data"?: Json | null,"id"?: string,"read_at"?: string | null,"title"?: string | null,"type"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "notifications_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"permissions": {
                  Row: {
                    "category": string,"code": string,"created_at": string,"description": string | null,"id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "category": string,"code": string,"created_at"?: string,"description"?: string | null,"id"?: string
                  }
                  Update: {
                    "category"?: string,"code"?: string,"created_at"?: string,"description"?: string | null,"id"?: string
                  }
                  Relationships: [
                    
                  ]
                },"profiles": {
                  Row: {
                    "account_status": Database["public"]['Enums']["account_status"],"auth_user_id": string,"avatar_url": string | null,"created_at": string,"email": string,"email_verified_at": string | null,"first_name": string | null,"id": string,"last_name": string | null,"phone": string | null,"phone_verified_at": string | null,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "account_status"?: Database["public"]['Enums']["account_status"],"auth_user_id": string,"avatar_url"?: string | null,"created_at"?: string,"email": string,"email_verified_at"?: string | null,"first_name"?: string | null,"id"?: string,"last_name"?: string | null,"phone"?: string | null,"phone_verified_at"?: string | null,"updated_at"?: string
                  }
                  Update: {
                    "account_status"?: Database["public"]['Enums']["account_status"],"auth_user_id"?: string,"avatar_url"?: string | null,"created_at"?: string,"email"?: string,"email_verified_at"?: string | null,"first_name"?: string | null,"id"?: string,"last_name"?: string | null,"phone"?: string | null,"phone_verified_at"?: string | null,"updated_at"?: string
                  }
                  Relationships: [
                    
                  ]
                },"properties": {
                  Row: {
                    "address": string | null,"city_id": string | null,"contact_phone": string | null,"created_at": string,"description": string | null,"house_rules": string | null,"id": string,"lat": number | null,"lng": number | null,"name": string,"neighbourhood_id": string | null,"property_type": Database["public"]['Enums']["property_type"],"published_at": string | null,"slug": string,"state_id": string | null,"status": Database["public"]['Enums']["property_status"],"university_id": string | null,"updated_at": string,"verification_status": Database["public"]['Enums']["verification_status"]
                  }
                  ComputedFields: never
                  Insert: {
                    "address"?: string | null,"city_id"?: string | null,"contact_phone"?: string | null,"created_at"?: string,"description"?: string | null,"house_rules"?: string | null,"id"?: string,"lat"?: number | null,"lng"?: number | null,"name": string,"neighbourhood_id"?: string | null,"property_type": Database["public"]['Enums']["property_type"],"published_at"?: string | null,"slug"?: string,"state_id"?: string | null,"status"?: Database["public"]['Enums']["property_status"],"university_id"?: string | null,"updated_at"?: string,"verification_status"?: Database["public"]['Enums']["verification_status"]
                  }
                  Update: {
                    "address"?: string | null,"city_id"?: string | null,"contact_phone"?: string | null,"created_at"?: string,"description"?: string | null,"house_rules"?: string | null,"id"?: string,"lat"?: number | null,"lng"?: number | null,"name"?: string,"neighbourhood_id"?: string | null,"property_type"?: Database["public"]['Enums']["property_type"],"published_at"?: string | null,"slug"?: string,"state_id"?: string | null,"status"?: Database["public"]['Enums']["property_status"],"university_id"?: string | null,"updated_at"?: string,"verification_status"?: Database["public"]['Enums']["verification_status"]
                  }
                  Relationships: [
                    {
      foreignKeyName: "properties_city_id_fkey"
      columns: ["city_id"]
isOneToOne: false
      referencedRelation: "cities"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "properties_neighbourhood_id_fkey"
      columns: ["neighbourhood_id"]
isOneToOne: false
      referencedRelation: "neighbourhoods"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "properties_state_id_fkey"
      columns: ["state_id"]
isOneToOne: false
      referencedRelation: "states"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "properties_university_id_fkey"
      columns: ["university_id"]
isOneToOne: false
      referencedRelation: "universities"
      referencedColumns: ["id"]
    }
                  ]
                },"property_agent_assignments": {
                  Row: {
                    "agent_user_id": string,"approved_at": string | null,"approved_by": string | null,"created_at": string,"expires_at": string | null,"id": string,"landlord_user_id": string,"property_id": string,"rejection_reason": string | null,"revoked_at": string | null,"revoked_by": string | null,"scope": Database["public"]['Enums']["assignment_scope"],"starts_at": string,"status": Database["public"]['Enums']["assignment_status"],"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "agent_user_id": string,"approved_at"?: string | null,"approved_by"?: string | null,"created_at"?: string,"expires_at"?: string | null,"id"?: string,"landlord_user_id": string,"property_id": string,"rejection_reason"?: string | null,"revoked_at"?: string | null,"revoked_by"?: string | null,"scope"?: Database["public"]['Enums']["assignment_scope"],"starts_at"?: string,"status"?: Database["public"]['Enums']["assignment_status"],"updated_at"?: string
                  }
                  Update: {
                    "agent_user_id"?: string,"approved_at"?: string | null,"approved_by"?: string | null,"created_at"?: string,"expires_at"?: string | null,"id"?: string,"landlord_user_id"?: string,"property_id"?: string,"rejection_reason"?: string | null,"revoked_at"?: string | null,"revoked_by"?: string | null,"scope"?: Database["public"]['Enums']["assignment_scope"],"starts_at"?: string,"status"?: Database["public"]['Enums']["assignment_status"],"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "property_agent_assignments_agent_user_id_fkey"
      columns: ["agent_user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "property_agent_assignments_approved_by_fkey"
      columns: ["approved_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "property_agent_assignments_landlord_user_id_fkey"
      columns: ["landlord_user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "property_agent_assignments_property_id_fkey"
      columns: ["property_id"]
isOneToOne: false
      referencedRelation: "properties"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "property_agent_assignments_revoked_by_fkey"
      columns: ["revoked_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"property_documents": {
                  Row: {
                    "created_at": string,"document_type": Database["public"]['Enums']["property_document_type"],"id": string,"property_id": string,"storage_path": string,"uploaded_by": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"document_type": Database["public"]['Enums']["property_document_type"],"id"?: string,"property_id": string,"storage_path": string,"uploaded_by": string
                  }
                  Update: {
                    "created_at"?: string,"document_type"?: Database["public"]['Enums']["property_document_type"],"id"?: string,"property_id"?: string,"storage_path"?: string,"uploaded_by"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "property_documents_property_id_fkey"
      columns: ["property_id"]
isOneToOne: false
      referencedRelation: "properties"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "property_documents_uploaded_by_fkey"
      columns: ["uploaded_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"property_facilities": {
                  Row: {
                    "facility": string,"property_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "facility": string,"property_id": string
                  }
                  Update: {
                    "facility"?: string,"property_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "property_facilities_property_id_fkey"
      columns: ["property_id"]
isOneToOne: false
      referencedRelation: "properties"
      referencedColumns: ["id"]
    }
                  ]
                },"property_images": {
                  Row: {
                    "bytes": number | null,"cloudinary_asset_id": string | null,"cloudinary_public_id": string | null,"created_at": string,"deletion_status": Database["public"]['Enums']["media_deletion_status"],"display_order": number,"format": string | null,"height": number | null,"id": string,"is_cover": boolean,"media_type": Database["public"]['Enums']["media_type"],"property_id": string,"storage_path": string | null,"uploaded_by": string | null,"width": number | null
                  }
                  ComputedFields: never
                  Insert: {
                    "bytes"?: number | null,"cloudinary_asset_id"?: string | null,"cloudinary_public_id"?: string | null,"created_at"?: string,"deletion_status"?: Database["public"]['Enums']["media_deletion_status"],"display_order"?: number,"format"?: string | null,"height"?: number | null,"id"?: string,"is_cover"?: boolean,"media_type"?: Database["public"]['Enums']["media_type"],"property_id": string,"storage_path"?: string | null,"uploaded_by"?: string | null,"width"?: number | null
                  }
                  Update: {
                    "bytes"?: number | null,"cloudinary_asset_id"?: string | null,"cloudinary_public_id"?: string | null,"created_at"?: string,"deletion_status"?: Database["public"]['Enums']["media_deletion_status"],"display_order"?: number,"format"?: string | null,"height"?: number | null,"id"?: string,"is_cover"?: boolean,"media_type"?: Database["public"]['Enums']["media_type"],"property_id"?: string,"storage_path"?: string | null,"uploaded_by"?: string | null,"width"?: number | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "property_images_property_id_fkey"
      columns: ["property_id"]
isOneToOne: false
      referencedRelation: "properties"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "property_images_uploaded_by_fkey"
      columns: ["uploaded_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"property_ownerships": {
                  Row: {
                    "assigned_at": string,"id": string,"is_primary_owner": boolean,"landlord_user_id": string,"ownership_share": number,"property_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "assigned_at"?: string,"id"?: string,"is_primary_owner"?: boolean,"landlord_user_id": string,"ownership_share"?: number,"property_id": string
                  }
                  Update: {
                    "assigned_at"?: string,"id"?: string,"is_primary_owner"?: boolean,"landlord_user_id"?: string,"ownership_share"?: number,"property_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "property_ownerships_landlord_user_id_fkey"
      columns: ["landlord_user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "property_ownerships_property_id_fkey"
      columns: ["property_id"]
isOneToOne: false
      referencedRelation: "properties"
      referencedColumns: ["id"]
    }
                  ]
                },"referral_codes": {
                  Row: {
                    "code": string,"created_at": string,"id": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "code": string,"created_at"?: string,"id"?: string,"user_id": string
                  }
                  Update: {
                    "code"?: string,"created_at"?: string,"id"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "referral_codes_user_id_fkey"
      columns: ["user_id"]
isOneToOne: true
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"referrals": {
                  Row: {
                    "attributed_at": string,"attribution_source": Database["public"]['Enums']["referral_attribution_source"],"created_at": string,"id": string,"referral_code_id": string,"referred_user_id": string,"referrer_user_id": string,"status": Database["public"]['Enums']["referral_status"]
                  }
                  ComputedFields: never
                  Insert: {
                    "attributed_at"?: string,"attribution_source"?: Database["public"]['Enums']["referral_attribution_source"],"created_at"?: string,"id"?: string,"referral_code_id": string,"referred_user_id": string,"referrer_user_id": string,"status"?: Database["public"]['Enums']["referral_status"]
                  }
                  Update: {
                    "attributed_at"?: string,"attribution_source"?: Database["public"]['Enums']["referral_attribution_source"],"created_at"?: string,"id"?: string,"referral_code_id"?: string,"referred_user_id"?: string,"referrer_user_id"?: string,"status"?: Database["public"]['Enums']["referral_status"]
                  }
                  Relationships: [
                    {
      foreignKeyName: "referrals_referral_code_id_fkey"
      columns: ["referral_code_id"]
isOneToOne: false
      referencedRelation: "referral_codes"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "referrals_referred_user_id_fkey"
      columns: ["referred_user_id"]
isOneToOne: true
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "referrals_referrer_user_id_fkey"
      columns: ["referrer_user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"bookings": {
                  Row: {
                    "cancelled_at": string | null,"cancelled_by": string | null,"cancellation_reason": string | null,"check_in_date": string,"check_out_date": string,"created_at": string,"hold_expires_at": string | null,"id": string,"notes": string | null,"property_id": string,"reference": string,"rental_period": Database["public"]['Enums']["rental_period"],"status": Database["public"]['Enums']["booking_status"],"student_id": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "cancelled_at"?: string | null,"cancelled_by"?: string | null,"cancellation_reason"?: string | null,"check_in_date": string,"check_out_date": string,"created_at"?: string,"hold_expires_at"?: string | null,"id"?: string,"notes"?: string | null,"property_id": string,"reference": string,"rental_period"?: Database["public"]['Enums']["rental_period"],"status"?: Database["public"]['Enums']["booking_status"],"student_id": string,"updated_at"?: string
                  }
                  Update: {
                    "cancelled_at"?: string | null,"cancelled_by"?: string | null,"cancellation_reason"?: string | null,"check_in_date"?: string,"check_out_date"?: string,"created_at"?: string,"hold_expires_at"?: string | null,"id"?: string,"notes"?: string | null,"property_id"?: string,"reference"?: string,"rental_period"?: Database["public"]['Enums']["rental_period"],"status"?: Database["public"]['Enums']["booking_status"],"student_id"?: string,"updated_at"?: string
                  }
                  Relationships: []
                },"booking_items": {
                  Row: {
                    "booking_id": string,"created_at": string,"id": string,"property_id": string,"rent_kobo_snapshot": number,"unit_id": string,"unit_name_snapshot": string,"unit_type_snapshot": string
                  }
                  ComputedFields: never
                  Insert: {
                    "booking_id": string,"created_at"?: string,"id"?: string,"property_id": string,"rent_kobo_snapshot": number,"unit_id": string,"unit_name_snapshot": string,"unit_type_snapshot": string
                  }
                  Update: {
                    "booking_id"?: string,"created_at"?: string,"id"?: string,"property_id"?: string,"rent_kobo_snapshot"?: number,"unit_id"?: string,"unit_name_snapshot"?: string,"unit_type_snapshot"?: string
                  }
                  Relationships: []
                },"booking_cost_breakdowns": {
                  Row: {
                    "booking_id": string,"caution_fee_kobo": number,"created_at": string,"currency": string,"fee_rule_version": string,"finding_fee_kobo": number,"finding_fee_rate_pct": number,"id": string,"legal_fee_kobo": number,"rent_kobo": number,"rental_period": Database["public"]['Enums']["rental_period"],"referrer_user_id": string | null,"service_fee_kobo": number,"service_fee_rate_pct": number,"total_kobo": number
                  }
                  ComputedFields: never
                  Insert: {
                    "booking_id": string,"caution_fee_kobo": number,"created_at"?: string,"currency"?: string,"fee_rule_version": string,"finding_fee_kobo": number,"finding_fee_rate_pct": number,"id"?: string,"legal_fee_kobo": number,"rent_kobo": number,"rental_period": Database["public"]['Enums']["rental_period"],"referrer_user_id"?: string | null,"service_fee_kobo": number,"service_fee_rate_pct": number,"total_kobo": number
                  }
                  Update: {
                    "booking_id"?: string,"caution_fee_kobo"?: number,"created_at"?: string,"currency"?: string,"fee_rule_version"?: string,"finding_fee_kobo"?: number,"finding_fee_rate_pct"?: number,"id"?: string,"legal_fee_kobo"?: number,"rent_kobo"?: number,"rental_period"?: Database["public"]['Enums']["rental_period"],"referrer_user_id"?: string | null,"service_fee_kobo"?: number,"service_fee_rate_pct"?: number,"total_kobo"?: number
                  }
                  Relationships: []
                },"booking_status_history": {
                  Row: {
                    "booking_id": string,"changed_at": string,"changed_by": string,"id": string,"new_status": Database["public"]['Enums']["booking_status"],"previous_status": Database["public"]['Enums']["booking_status"] | null,"reason": string | null,"source": Database["public"]['Enums']["booking_status_source"]
                  }
                  ComputedFields: never
                  Insert: {
                    "booking_id": string,"changed_at"?: string,"changed_by": string,"id"?: string,"new_status": Database["public"]['Enums']["booking_status"],"previous_status"?: Database["public"]['Enums']["booking_status"] | null,"reason"?: string | null,"source": Database["public"]['Enums']["booking_status_source"]
                  }
                  Update: {
                    "booking_id"?: string,"changed_at"?: string,"changed_by"?: string,"id"?: string,"new_status"?: Database["public"]['Enums']["booking_status"],"previous_status"?: Database["public"]['Enums']["booking_status"] | null,"reason"?: string | null,"source"?: Database["public"]['Enums']["booking_status_source"]
                  }
                  Relationships: []
                },"booking_cancellations": {
                  Row: {
                    "booking_id": string,"cancelled_at": string,"cancelled_by": string,"id": string,"reason": string
                  }
                  ComputedFields: never
                  Insert: {
                    "booking_id": string,"cancelled_at"?: string,"cancelled_by": string,"id"?: string,"reason": string
                  }
                  Update: {
                    "booking_id"?: string,"cancelled_at"?: string,"cancelled_by"?: string,"id"?: string,"reason"?: string
                  }
                  Relationships: []
                },"booking_checkins": {
                  Row: {
                    "booking_id": string,"checked_in_at": string,"checked_in_by": string,"id": string,"notes": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "booking_id": string,"checked_in_at"?: string,"checked_in_by": string,"id"?: string,"notes"?: string | null
                  }
                  Update: {
                    "booking_id"?: string,"checked_in_at"?: string,"checked_in_by"?: string,"id"?: string,"notes"?: string | null
                  }
                  Relationships: []
                },"booking_checkouts": {
                  Row: {
                    "booking_id": string,"checked_out_at": string,"checked_out_by": string,"id": string,"notes": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "booking_id": string,"checked_out_at"?: string,"checked_out_by": string,"id"?: string,"notes"?: string | null
                  }
                  Update: {
                    "booking_id"?: string,"checked_out_at"?: string,"checked_out_by"?: string,"id"?: string,"notes"?: string | null
                  }
                  Relationships: []
                },"booking_idempotency_keys": {
                  Row: {
                    "booking_id": string | null,"created_at": string,"id": string,"key": string,"operation": string,"request_hash": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "booking_id"?: string | null,"created_at"?: string,"id"?: string,"key": string,"operation": string,"request_hash": string,"user_id": string
                  }
                  Update: {
                    "booking_id"?: string | null,"created_at"?: string,"id"?: string,"key"?: string,"operation"?: string,"request_hash"?: string,"user_id"?: string
                  }
                  Relationships: []
                },"payment_attempts": {
                  Row: {
                    "amount_kobo": number,"booking_id": string,"created_at": string,"currency": string,"failure_reason": string | null,"id": string,"paystack_access_code": string | null,"paystack_authorization_url": string | null,"provider_response": Json | null,"provider_verified_at": string | null,"reconciliation_notes": string | null,"reconciliation_status": Database["public"]['Enums']["reconciliation_status"],"reference": string,"status": Database["public"]['Enums']["payment_status"],"student_id": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "amount_kobo": number,"booking_id": string,"created_at"?: string,"currency"?: string,"failure_reason"?: string | null,"id"?: string,"paystack_access_code"?: string | null,"paystack_authorization_url"?: string | null,"provider_response"?: Json | null,"provider_verified_at"?: string | null,"reconciliation_notes"?: string | null,"reconciliation_status"?: Database["public"]['Enums']["reconciliation_status"],"reference": string,"status"?: Database["public"]['Enums']["payment_status"],"student_id": string,"updated_at"?: string
                  }
                  Update: {
                    "amount_kobo"?: number,"booking_id"?: string,"created_at"?: string,"currency"?: string,"failure_reason"?: string | null,"id"?: string,"paystack_access_code"?: string | null,"paystack_authorization_url"?: string | null,"provider_response"?: Json | null,"provider_verified_at"?: string | null,"reconciliation_notes"?: string | null,"reconciliation_status"?: Database["public"]['Enums']["reconciliation_status"],"reference"?: string,"status"?: Database["public"]['Enums']["payment_status"],"student_id"?: string,"updated_at"?: string
                  }
                  Relationships: []
                },"webhook_events": {
                  Row: {
                    "created_at": string,"event_type": string,"id": string,"payment_attempt_id": string | null,"processed_at": string | null,"processing_result": string | null,"provider_event_id": string | null,"raw_payload": Json,"reference": string | null,"signature_valid": boolean
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"event_type": string,"id"?: string,"payment_attempt_id"?: string | null,"processed_at"?: string | null,"processing_result"?: string | null,"provider_event_id"?: string | null,"raw_payload": Json,"reference"?: string | null,"signature_valid"?: boolean
                  }
                  Update: {
                    "created_at"?: string,"event_type"?: string,"id"?: string,"payment_attempt_id"?: string | null,"processed_at"?: string | null,"processing_result"?: string | null,"provider_event_id"?: string | null,"raw_payload"?: Json,"reference"?: string | null,"signature_valid"?: boolean
                  }
                  Relationships: []
                },"financial_accounts": {
                  Row: {"code": string,"created_at": string,"description": string | null,"name": string,"type": Database["public"]['Enums']["account_type"]}
                  ComputedFields: never
                  Insert: {"code": string,"created_at"?: string,"description"?: string | null,"name": string,"type": Database["public"]['Enums']["account_type"]}
                  Update: {"code"?: string,"created_at"?: string,"description"?: string | null,"name"?: string,"type"?: Database["public"]['Enums']["account_type"]}
                  Relationships: []
                },"financial_ledger_entries": {
                  Row: {"account_code": string,"actor_user_id": string | null,"booking_id": string | null,"created_at": string,"credit_kobo": number,"currency": string,"debit_kobo": number,"description": string | null,"effective_at": string,"entry_type": Database["public"]['Enums']["ledger_entry_type"],"id": string,"idempotency_key": string | null,"payment_attempt_id": string | null,"reversal_of_id": string | null,"source_id": string | null,"source_type": string,"transaction_id": string}
                  ComputedFields: never
                  Insert: {"account_code": string,"actor_user_id"?: string | null,"booking_id"?: string | null,"created_at"?: string,"credit_kobo"?: number,"currency"?: string,"debit_kobo"?: number,"description"?: string | null,"effective_at"?: string,"entry_type": Database["public"]['Enums']["ledger_entry_type"],"id"?: string,"idempotency_key"?: string | null,"payment_attempt_id"?: string | null,"reversal_of_id"?: string | null,"source_id"?: string | null,"source_type": string,"transaction_id": string}
                  Update: {"account_code"?: string,"actor_user_id"?: string | null,"booking_id"?: string | null,"created_at"?: string,"credit_kobo"?: number,"currency"?: string,"debit_kobo"?: number,"description"?: string | null,"effective_at"?: string,"entry_type"?: Database["public"]['Enums']["ledger_entry_type"],"id"?: string,"idempotency_key"?: string | null,"payment_attempt_id"?: string | null,"reversal_of_id"?: string | null,"source_id"?: string | null,"source_type"?: string,"transaction_id"?: string}
                  Relationships: []
                },"booking_financial_allocations": {
                  Row: {"allocation_snapshot": Json,"booking_id": string,"caution_fee_kobo": number,"created_at": string,"finding_fee_kobo": number,"id": string,"legal_fee_kobo": number,"payment_attempt_id": string,"referrer_attributed": boolean,"referrer_user_id": string | null,"rent_kobo": number,"service_fee_kobo": number,"total_kobo": number,"transaction_id": string}
                  ComputedFields: never
                  Insert: {"allocation_snapshot": Json,"booking_id": string,"caution_fee_kobo": number,"created_at"?: string,"finding_fee_kobo": number,"id"?: string,"legal_fee_kobo": number,"payment_attempt_id": string,"referrer_attributed"?: boolean,"referrer_user_id"?: string | null,"rent_kobo": number,"service_fee_kobo": number,"total_kobo": number,"transaction_id": string}
                  Update: {"allocation_snapshot"?: Json,"booking_id"?: string,"caution_fee_kobo"?: number,"created_at"?: string,"finding_fee_kobo"?: number,"id"?: string,"legal_fee_kobo"?: number,"payment_attempt_id"?: string,"referrer_attributed"?: boolean,"referrer_user_id"?: string | null,"rent_kobo"?: number,"service_fee_kobo"?: number,"total_kobo"?: number,"transaction_id"?: string}
                  Relationships: []
                },"payout_requests": {
                  Row: {"amount_kobo": number,"bank_account_ref": string | null,"cancellation_reason": string | null,"created_at": string,"currency": string,"id": string,"ledger_transaction_id": string | null,"notes": string | null,"party_type": Database["public"]['Enums']["payout_party_type"],"rejection_reason": string | null,"request_user_id": string,"reviewed_at": string | null,"reviewed_by": string | null,"status": Database["public"]['Enums']["payout_status"],"updated_at": string}
                  ComputedFields: never
                  Insert: {"amount_kobo": number,"bank_account_ref"?: string | null,"cancellation_reason"?: string | null,"created_at"?: string,"currency"?: string,"id"?: string,"ledger_transaction_id"?: string | null,"notes"?: string | null,"party_type": Database["public"]['Enums']["payout_party_type"],"rejection_reason"?: string | null,"request_user_id": string,"reviewed_at"?: string | null,"reviewed_by"?: string | null,"status"?: Database["public"]['Enums']["payout_status"],"updated_at"?: string}
                  Update: {"amount_kobo"?: number,"bank_account_ref"?: string | null,"cancellation_reason"?: string | null,"created_at"?: string,"currency"?: string,"id"?: string,"ledger_transaction_id"?: string | null,"notes"?: string | null,"party_type"?: Database["public"]['Enums']["payout_party_type"],"rejection_reason"?: string | null,"request_user_id"?: string,"reviewed_at"?: string | null,"reviewed_by"?: string | null,"status"?: Database["public"]['Enums']["payout_status"],"updated_at"?: string}
                  Relationships: []
                },"referral_attribution_snapshots": {
                  Row: {"attribution_reason": string | null,"attributed": boolean,"booking_id": string,"created_at": string,"id": string,"referral_id": string | null,"referrer_user_id": string | null}
                  ComputedFields: never
                  Insert: {"attribution_reason"?: string | null,"attributed"?: boolean,"booking_id": string,"created_at"?: string,"id"?: string,"referral_id"?: string | null,"referrer_user_id"?: string | null}
                  Update: {"attribution_reason"?: string | null,"attributed"?: boolean,"booking_id"?: string,"created_at"?: string,"id"?: string,"referral_id"?: string | null,"referrer_user_id"?: string | null}
                  Relationships: []
                },"notification_outbox": {
                  Row: {"attempts": number,"created_at": string,"delivered_at": string | null,"error_message": string | null,"event_type": string,"id": string,"last_attempt_at": string | null,"next_retry_at": string | null,"payload": Json,"processing_lease_expires_at": string | null,"recipient_id": string,"resource_id": string,"resource_type": string,"status": Database["public"]['Enums']["outbox_status"] | string,"updated_at": string}
                  ComputedFields: never
                  Insert: {"attempts"?: number,"created_at"?: string,"delivered_at"?: string | null,"error_message"?: string | null,"event_type": string,"id"?: string,"last_attempt_at"?: string | null,"next_retry_at"?: string | null,"payload": Json,"processing_lease_expires_at"?: string | null,"recipient_id": string,"resource_id": string,"resource_type": string,"status"?: Database["public"]['Enums']["outbox_status"] | string,"updated_at"?: string}
                  Update: {"attempts"?: number,"created_at"?: string,"delivered_at"?: string | null,"error_message"?: string | null,"event_type"?: string,"id"?: string,"last_attempt_at"?: string | null,"next_retry_at"?: string | null,"payload"?: Json,"processing_lease_expires_at"?: string | null,"recipient_id"?: string,"resource_id"?: string,"resource_type"?: string,"status"?: Database["public"]['Enums']["outbox_status"] | string,"updated_at"?: string}
                  Relationships: []
                },"conversations": {
                  Row: {"agent_id": string | null,"booking_id": string | null,"created_at": string,"id": string,"landlord_id": string | null,"property_id": string,"student_id": string,"subject": string,"type": Database["public"]['Enums']["conversation_type"],"updated_at": string}
                  ComputedFields: never
                  Insert: {"agent_id"?: string | null,"booking_id"?: string | null,"created_at"?: string,"id"?: string,"landlord_id"?: string | null,"property_id": string,"student_id": string,"subject"?: string,"type": Database["public"]['Enums']["conversation_type"],"updated_at"?: string}
                  Update: {"agent_id"?: string | null,"booking_id"?: string | null,"created_at"?: string,"id"?: string,"landlord_id"?: string | null,"property_id"?: string,"student_id"?: string,"subject"?: string,"type"?: Database["public"]['Enums']["conversation_type"],"updated_at"?: string}
                  Relationships: []
                },"messages": {
                  Row: {"body": string,"conversation_id": string,"created_at": string,"id": string,"sender_id": string,"status": Database["public"]['Enums']["message_status"]}
                  ComputedFields: never
                  Insert: {"body": string,"conversation_id": string,"created_at"?: string,"id"?: string,"sender_id": string,"status"?: Database["public"]['Enums']["message_status"]}
                  Update: {"body"?: string,"conversation_id"?: string,"created_at"?: string,"id"?: string,"sender_id"?: string,"status"?: Database["public"]['Enums']["message_status"]}
                  Relationships: []
                },"conversation_read_state": {
                  Row: {"conversation_id": string,"last_read_at": string,"user_id": string}
                  ComputedFields: never
                  Insert: {"conversation_id": string,"last_read_at"?: string,"user_id": string}
                  Update: {"conversation_id"?: string,"last_read_at"?: string,"user_id"?: string}
                  Relationships: []
                },"reviews": {
                  Row: {"body": string | null,"booking_id": string,"created_at": string,"id": string,"property_id": string,"rating": number,"status": Database["public"]['Enums']["review_status"],"student_id": string,"title": string | null,"updated_at": string}
                  ComputedFields: never
                  Insert: {"body"?: string | null,"booking_id": string,"created_at"?: string,"id"?: string,"property_id": string,"rating": number,"status"?: Database["public"]['Enums']["review_status"],"student_id": string,"title"?: string | null,"updated_at"?: string}
                  Update: {"body"?: string | null,"booking_id"?: string,"created_at"?: string,"id"?: string,"property_id"?: string,"rating"?: number,"status"?: Database["public"]['Enums']["review_status"],"student_id"?: string,"title"?: string | null,"updated_at"?: string}
                  Relationships: []
                },"review_responses": {
                  Row: {"body": string,"created_at": string,"id": string,"responder_id": string,"review_id": string}
                  ComputedFields: never
                  Insert: {"body": string,"created_at"?: string,"id"?: string,"responder_id": string,"review_id": string}
                  Update: {"body"?: string,"created_at"?: string,"id"?: string,"responder_id"?: string,"review_id"?: string}
                  Relationships: []
                },"review_reports": {
                  Row: {"created_at": string,"id": string,"reason": string,"reporter_id": string,"resolution_note": string | null,"reviewed_at": string | null,"reviewed_by": string | null,"review_id": string,"status": Database["public"]['Enums']["review_report_status"]}
                  ComputedFields: never
                  Insert: {"created_at"?: string,"id"?: string,"reason": string,"reporter_id": string,"resolution_note"?: string | null,"reviewed_at"?: string | null,"reviewed_by"?: string | null,"review_id": string,"status"?: Database["public"]['Enums']["review_report_status"]}
                  Update: {"created_at"?: string,"id"?: string,"reason"?: string,"reporter_id"?: string,"resolution_note"?: string | null,"reviewed_at"?: string | null,"reviewed_by"?: string | null,"review_id"?: string,"status"?: Database["public"]['Enums']["review_report_status"]}
                  Relationships: []
                },"role_permissions": {
                  Row: {
                    "created_at": string,"permission_id": string,"role_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"permission_id": string,"role_id": string
                  }
                  Update: {
                    "created_at"?: string,"permission_id"?: string,"role_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "role_permissions_permission_id_fkey"
      columns: ["permission_id"]
isOneToOne: false
      referencedRelation: "permissions"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "role_permissions_role_id_fkey"
      columns: ["role_id"]
isOneToOne: false
      referencedRelation: "roles"
      referencedColumns: ["id"]
    }
                  ]
                },"roles": {
                  Row: {
                    "created_at": string,"description": string | null,"display_name": string,"id": string,"is_administrative": boolean,"is_assignable_via_api": boolean,"name": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"description"?: string | null,"display_name": string,"id"?: string,"is_administrative"?: boolean,"is_assignable_via_api"?: boolean,"name": string
                  }
                  Update: {
                    "created_at"?: string,"description"?: string | null,"display_name"?: string,"id"?: string,"is_administrative"?: boolean,"is_assignable_via_api"?: boolean,"name"?: string
                  }
                  Relationships: [
                    
                  ]
                },"states": {
                  Row: {
                    "code": string,"created_at": string,"id": string,"name": string
                  }
                  ComputedFields: never
                  Insert: {
                    "code": string,"created_at"?: string,"id"?: string,"name": string
                  }
                  Update: {
                    "code"?: string,"created_at"?: string,"id"?: string,"name"?: string
                  }
                  Relationships: [
                    
                  ]
                },"student_profiles": {
                  Row: {
                    "created_at": string,"department": string | null,"faculty": string | null,"id": string,"level": string | null,"matric_number": string | null,"university_id": string | null,"updated_at": string,"user_id": string,"verification_status": Database["public"]['Enums']["verification_status"],"verified_at": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"department"?: string | null,"faculty"?: string | null,"id"?: string,"level"?: string | null,"matric_number"?: string | null,"university_id"?: string | null,"updated_at"?: string,"user_id": string,"verification_status"?: Database["public"]['Enums']["verification_status"],"verified_at"?: string | null
                  }
                  Update: {
                    "created_at"?: string,"department"?: string | null,"faculty"?: string | null,"id"?: string,"level"?: string | null,"matric_number"?: string | null,"university_id"?: string | null,"updated_at"?: string,"user_id"?: string,"verification_status"?: Database["public"]['Enums']["verification_status"],"verified_at"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "student_profiles_university_fk"
      columns: ["university_id"]
isOneToOne: false
      referencedRelation: "universities"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "student_profiles_user_id_fkey"
      columns: ["user_id"]
isOneToOne: true
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"unit_facilities": {
                  Row: {
                    "facility": string,"unit_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "facility": string,"unit_id": string
                  }
                  Update: {
                    "facility"?: string,"unit_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "unit_facilities_unit_id_fkey"
      columns: ["unit_id"]
isOneToOne: false
      referencedRelation: "units"
      referencedColumns: ["id"]
    }
                  ]
                },"unit_images": {
                  Row: {
                    "bytes": number | null,"cloudinary_asset_id": string | null,"cloudinary_public_id": string | null,"created_at": string,"deletion_status": Database["public"]['Enums']["media_deletion_status"],"display_order": number,"format": string | null,"height": number | null,"id": string,"is_cover": boolean,"media_type": Database["public"]['Enums']["media_type"],"storage_path": string | null,"unit_id": string,"uploaded_by": string | null,"width": number | null
                  }
                  ComputedFields: never
                  Insert: {
                    "bytes"?: number | null,"cloudinary_asset_id"?: string | null,"cloudinary_public_id"?: string | null,"created_at"?: string,"deletion_status"?: Database["public"]['Enums']["media_deletion_status"],"display_order"?: number,"format"?: string | null,"height"?: number | null,"id"?: string,"is_cover"?: boolean,"media_type"?: Database["public"]['Enums']["media_type"],"storage_path"?: string | null,"unit_id": string,"uploaded_by"?: string | null,"width"?: number | null
                  }
                  Update: {
                    "bytes"?: number | null,"cloudinary_asset_id"?: string | null,"cloudinary_public_id"?: string | null,"created_at"?: string,"deletion_status"?: Database["public"]['Enums']["media_deletion_status"],"display_order"?: number,"format"?: string | null,"height"?: number | null,"id"?: string,"is_cover"?: boolean,"media_type"?: Database["public"]['Enums']["media_type"],"storage_path"?: string | null,"unit_id"?: string,"uploaded_by"?: string | null,"width"?: number | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "unit_images_unit_id_fkey"
      columns: ["unit_id"]
isOneToOne: false
      referencedRelation: "units"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "unit_images_uploaded_by_fkey"
      columns: ["uploaded_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"units": {
                  Row: {
                    "available_from": string | null,"capacity": number,"caution_fee_kobo": number,"created_at": string,"id": string,"legal_fee_kobo": number,"name": string,"property_id": string,"rent_kobo": number,"status": Database["public"]['Enums']["unit_status"],"unit_type": Database["public"]['Enums']["unit_type"],"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "available_from"?: string | null,"capacity"?: number,"caution_fee_kobo"?: number,"created_at"?: string,"id"?: string,"legal_fee_kobo"?: number,"name": string,"property_id": string,"rent_kobo": number,"status"?: Database["public"]['Enums']["unit_status"],"unit_type": Database["public"]['Enums']["unit_type"],"updated_at"?: string
                  }
                  Update: {
                    "available_from"?: string | null,"capacity"?: number,"caution_fee_kobo"?: number,"created_at"?: string,"id"?: string,"legal_fee_kobo"?: number,"name"?: string,"property_id"?: string,"rent_kobo"?: number,"status"?: Database["public"]['Enums']["unit_status"],"unit_type"?: Database["public"]['Enums']["unit_type"],"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "units_property_id_fkey"
      columns: ["property_id"]
isOneToOne: false
      referencedRelation: "properties"
      referencedColumns: ["id"]
    }
                  ]
                },"universities": {
                  Row: {
                    "city_id": string | null,"created_at": string,"id": string,"name": string,"short_name": string | null,"state_id": string,"type": Database["public"]['Enums']["university_type"]
                  }
                  ComputedFields: never
                  Insert: {
                    "city_id"?: string | null,"created_at"?: string,"id"?: string,"name": string,"short_name"?: string | null,"state_id": string,"type"?: Database["public"]['Enums']["university_type"]
                  }
                  Update: {
                    "city_id"?: string | null,"created_at"?: string,"id"?: string,"name"?: string,"short_name"?: string | null,"state_id"?: string,"type"?: Database["public"]['Enums']["university_type"]
                  }
                  Relationships: [
                    {
      foreignKeyName: "universities_city_id_fkey"
      columns: ["city_id"]
isOneToOne: false
      referencedRelation: "cities"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "universities_state_id_fkey"
      columns: ["state_id"]
isOneToOne: false
      referencedRelation: "states"
      referencedColumns: ["id"]
    }
                  ]
                },"user_permissions": {
                  Row: {
                    "granted": boolean,"granted_at": string,"granted_by": string | null,"id": string,"permission_id": string,"reason": string | null,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "granted"?: boolean,"granted_at"?: string,"granted_by"?: string | null,"id"?: string,"permission_id": string,"reason"?: string | null,"user_id": string
                  }
                  Update: {
                    "granted"?: boolean,"granted_at"?: string,"granted_by"?: string | null,"id"?: string,"permission_id"?: string,"reason"?: string | null,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "user_permissions_granted_by_fkey"
      columns: ["granted_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "user_permissions_permission_id_fkey"
      columns: ["permission_id"]
isOneToOne: false
      referencedRelation: "permissions"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "user_permissions_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"user_roles": {
                  Row: {
                    "assigned_at": string,"assigned_by": string | null,"created_at": string,"expires_at": string | null,"id": string,"revoked_at": string | null,"revoked_by": string | null,"role_id": string,"status": Database["public"]['Enums']["role_assignment_status"],"updated_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "assigned_at"?: string,"assigned_by"?: string | null,"created_at"?: string,"expires_at"?: string | null,"id"?: string,"revoked_at"?: string | null,"revoked_by"?: string | null,"role_id": string,"status"?: Database["public"]['Enums']["role_assignment_status"],"updated_at"?: string,"user_id": string
                  }
                  Update: {
                    "assigned_at"?: string,"assigned_by"?: string | null,"created_at"?: string,"expires_at"?: string | null,"id"?: string,"revoked_at"?: string | null,"revoked_by"?: string | null,"role_id"?: string,"status"?: Database["public"]['Enums']["role_assignment_status"],"updated_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "user_roles_assigned_by_fkey"
      columns: ["assigned_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "user_roles_revoked_by_fkey"
      columns: ["revoked_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "user_roles_role_id_fkey"
      columns: ["role_id"]
isOneToOne: false
      referencedRelation: "roles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "user_roles_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"user_status_history": {
                  Row: {
                    "changed_at": string,"changed_by": string | null,"id": string,"new_status": Database["public"]['Enums']["account_status"],"previous_status": Database["public"]['Enums']["account_status"] | null,"reason": string | null,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "changed_at"?: string,"changed_by"?: string | null,"id"?: string,"new_status": Database["public"]['Enums']["account_status"],"previous_status"?: Database["public"]['Enums']["account_status"] | null,"reason"?: string | null,"user_id": string
                  }
                  Update: {
                    "changed_at"?: string,"changed_by"?: string | null,"id"?: string,"new_status"?: Database["public"]['Enums']["account_status"],"previous_status"?: Database["public"]['Enums']["account_status"] | null,"reason"?: string | null,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "user_status_history_changed_by_fkey"
      columns: ["changed_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "user_status_history_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"verification_cases": {
                  Row: {
                    "created_at": string,"decision_notes": string | null,"entity_property_id": string | null,"entity_type": Database["public"]['Enums']["verification_entity_type"],"entity_user_id": string | null,"id": string,"reviewed_at": string | null,"reviewed_by": string | null,"status": Database["public"]['Enums']["verification_status"],"submitted_at": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"decision_notes"?: string | null,"entity_property_id"?: string | null,"entity_type": Database["public"]['Enums']["verification_entity_type"],"entity_user_id"?: string | null,"id"?: string,"reviewed_at"?: string | null,"reviewed_by"?: string | null,"status"?: Database["public"]['Enums']["verification_status"],"submitted_at"?: string,"updated_at"?: string
                  }
                  Update: {
                    "created_at"?: string,"decision_notes"?: string | null,"entity_property_id"?: string | null,"entity_type"?: Database["public"]['Enums']["verification_entity_type"],"entity_user_id"?: string | null,"id"?: string,"reviewed_at"?: string | null,"reviewed_by"?: string | null,"status"?: Database["public"]['Enums']["verification_status"],"submitted_at"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "verification_cases_entity_property_id_fkey"
      columns: ["entity_property_id"]
isOneToOne: false
      referencedRelation: "properties"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "verification_cases_entity_user_id_fkey"
      columns: ["entity_user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "verification_cases_reviewed_by_fkey"
      columns: ["reviewed_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"verification_decisions": {
                  Row: {
                    "decided_at": string,"decided_by": string,"decision": Database["public"]['Enums']["verification_decision"],"id": string,"reason": string | null,"verification_case_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "decided_at"?: string,"decided_by": string,"decision": Database["public"]['Enums']["verification_decision"],"id"?: string,"reason"?: string | null,"verification_case_id": string
                  }
                  Update: {
                    "decided_at"?: string,"decided_by"?: string,"decision"?: Database["public"]['Enums']["verification_decision"],"id"?: string,"reason"?: string | null,"verification_case_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "verification_decisions_decided_by_fkey"
      columns: ["decided_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "verification_decisions_verification_case_id_fkey"
      columns: ["verification_case_id"]
isOneToOne: false
      referencedRelation: "verification_cases"
      referencedColumns: ["id"]
    }
                  ]
                },"verification_documents": {
                  Row: {
                    "created_at": string,"evidence_type": Database["public"]['Enums']["verification_evidence_type"],"id": string,"storage_path": string,"uploaded_by": string,"verification_case_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"evidence_type": Database["public"]['Enums']["verification_evidence_type"],"id"?: string,"storage_path": string,"uploaded_by": string,"verification_case_id": string
                  }
                  Update: {
                    "created_at"?: string,"evidence_type"?: Database["public"]['Enums']["verification_evidence_type"],"id"?: string,"storage_path"?: string,"uploaded_by"?: string,"verification_case_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "verification_documents_uploaded_by_fkey"
      columns: ["uploaded_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "verification_documents_verification_case_id_fkey"
      columns: ["verification_case_id"]
isOneToOne: false
      referencedRelation: "verification_cases"
      referencedColumns: ["id"]
    }
                  ]
                },"support_tickets": {
                  Row: {
                    "id": string,"reference": string,"subject": string,"description": string,"category": Database["public"]['Enums']["ticket_category"],"priority": Database["public"]['Enums']["ticket_priority"],"status": Database["public"]['Enums']["ticket_status"],"requester_id": string,"requester_role": string,"assigned_to": string | null,"escalated_by": string | null,"booking_id": string | null,"payment_attempt_id": string | null,"property_id": string | null,"review_id": string | null,"verification_case_id": string | null,"first_response_at": string | null,"resolved_at": string | null,"closed_at": string | null,"sla_due_at": string | null,"resolution_note": string | null,"created_at": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "id"?: string,"reference"?: string,"subject": string,"description": string,"category": Database["public"]['Enums']["ticket_category"],"priority"?: Database["public"]['Enums']["ticket_priority"],"status"?: Database["public"]['Enums']["ticket_status"],"requester_id": string,"requester_role": string,"assigned_to"?: string | null,"escalated_by"?: string | null,"booking_id"?: string | null,"payment_attempt_id"?: string | null,"property_id"?: string | null,"review_id"?: string | null,"verification_case_id"?: string | null,"first_response_at"?: string | null,"resolved_at"?: string | null,"closed_at"?: string | null,"sla_due_at"?: string | null,"resolution_note"?: string | null,"created_at"?: string,"updated_at"?: string
                  }
                  Update: {
                    "id"?: string,"reference"?: string,"subject"?: string,"description"?: string,"category"?: Database["public"]['Enums']["ticket_category"],"priority"?: Database["public"]['Enums']["ticket_priority"],"status"?: Database["public"]['Enums']["ticket_status"],"requester_id"?: string,"requester_role"?: string,"assigned_to"?: string | null,"escalated_by"?: string | null,"booking_id"?: string | null,"payment_attempt_id"?: string | null,"property_id"?: string | null,"review_id"?: string | null,"verification_case_id"?: string | null,"first_response_at"?: string | null,"resolved_at"?: string | null,"closed_at"?: string | null,"sla_due_at"?: string | null,"resolution_note"?: string | null,"created_at"?: string,"updated_at"?: string
                  }
                  Relationships: []
                },"ticket_messages": {
                  Row: {
                    "id": string,"ticket_id": string,"sender_id": string,"body": string,"visibility": Database["public"]['Enums']["ticket_message_visibility"],"created_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "id"?: string,"ticket_id": string,"sender_id": string,"body": string,"visibility"?: Database["public"]['Enums']["ticket_message_visibility"],"created_at"?: string
                  }
                  Update: {
                    "id"?: string,"ticket_id"?: string,"sender_id"?: string,"body"?: string,"visibility"?: Database["public"]['Enums']["ticket_message_visibility"],"created_at"?: string
                  }
                  Relationships: []
                },"ticket_assignments": {
                  Row: {
                    "id": string,"ticket_id": string,"assigned_by": string,"assigned_to": string | null,"reason": string | null,"created_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "id"?: string,"ticket_id": string,"assigned_by": string,"assigned_to"?: string | null,"reason"?: string | null,"created_at"?: string
                  }
                  Update: {
                    "id"?: string,"ticket_id"?: string,"assigned_by"?: string,"assigned_to"?: string | null,"reason"?: string | null,"created_at"?: string
                  }
                  Relationships: []
                },"ticket_status_history": {
                  Row: {
                    "id": string,"ticket_id": string,"from_status": Database["public"]['Enums']["ticket_status"] | null,"to_status": Database["public"]['Enums']["ticket_status"],"changed_by": string,"reason": string | null,"created_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "id"?: string,"ticket_id": string,"from_status"?: Database["public"]['Enums']["ticket_status"] | null,"to_status": Database["public"]['Enums']["ticket_status"],"changed_by": string,"reason"?: string | null,"created_at"?: string
                  }
                  Update: {
                    "id"?: string,"ticket_id"?: string,"from_status"?: Database["public"]['Enums']["ticket_status"] | null,"to_status"?: Database["public"]['Enums']["ticket_status"],"changed_by"?: string,"reason"?: string | null,"created_at"?: string
                  }
                  Relationships: []
                },"ticket_attachments": {
                  Row: {
                    "id": string,"ticket_id": string,"uploaded_by": string,"storage_path": string,"file_name": string,"content_type": string,"size_bytes": number,"created_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "id"?: string,"ticket_id": string,"uploaded_by": string,"storage_path": string,"file_name": string,"content_type": string,"size_bytes": number,"created_at"?: string
                  }
                  Update: {
                    "id"?: string,"ticket_id"?: string,"uploaded_by"?: string,"storage_path"?: string,"file_name"?: string,"content_type"?: string,"size_bytes"?: number,"created_at"?: string
                  }
                  Relationships: []
                },"risk_flags": {
                  Row: {
                    "id": string,"reference": string,"category": Database["public"]['Enums']["risk_flag_category"],"severity": Database["public"]['Enums']["risk_severity"],"status": Database["public"]['Enums']["risk_flag_status"],"title": string,"description": string,"subject_type": string,"subject_id": string | null,"raised_by": string,"raised_at": string,"assigned_to": string | null,"resolution_note": string | null,"resolved_by": string | null,"resolved_at": string | null,"evidence": Json,"created_at": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "id"?: string,"reference"?: string,"category": Database["public"]['Enums']["risk_flag_category"],"severity"?: Database["public"]['Enums']["risk_severity"],"status"?: Database["public"]['Enums']["risk_flag_status"],"title": string,"description": string,"subject_type": string,"subject_id"?: string | null,"raised_by": string,"raised_at"?: string,"assigned_to"?: string | null,"resolution_note"?: string | null,"resolved_by"?: string | null,"resolved_at"?: string | null,"evidence"?: Json,"created_at"?: string,"updated_at"?: string
                  }
                  Update: {
                    "id"?: string,"reference"?: string,"category"?: Database["public"]['Enums']["risk_flag_category"],"severity"?: Database["public"]['Enums']["risk_severity"],"status"?: Database["public"]['Enums']["risk_flag_status"],"title"?: string,"description"?: string,"subject_type"?: string,"subject_id"?: string | null,"raised_by"?: string,"raised_at"?: string,"assigned_to"?: string | null,"resolution_note"?: string | null,"resolved_by"?: string | null,"resolved_at"?: string | null,"evidence"?: Json,"created_at"?: string,"updated_at"?: string
                  }
                  Relationships: []
                },"risk_notes": {
                  Row: {
                    "id": string,"flag_id": string,"author_id": string,"body": string,"visibility": Database["public"]['Enums']["risk_note_visibility"],"created_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "id"?: string,"flag_id": string,"author_id": string,"body": string,"visibility"?: Database["public"]['Enums']["risk_note_visibility"],"created_at"?: string
                  }
                  Update: {
                    "id"?: string,"flag_id"?: string,"author_id"?: string,"body"?: string,"visibility"?: Database["public"]['Enums']["risk_note_visibility"],"created_at"?: string
                  }
                  Relationships: []
                },"risk_status_history": {
                  Row: {
                    "id": string,"flag_id": string,"from_status": Database["public"]['Enums']["risk_flag_status"] | null,"to_status": Database["public"]['Enums']["risk_flag_status"],"changed_by": string,"reason": string | null,"created_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "id"?: string,"flag_id": string,"from_status"?: Database["public"]['Enums']["risk_flag_status"] | null,"to_status": Database["public"]['Enums']["risk_flag_status"],"changed_by": string,"reason"?: string | null,"created_at"?: string
                  }
                  Update: {
                    "id"?: string,"flag_id"?: string,"from_status"?: Database["public"]['Enums']["risk_flag_status"] | null,"to_status"?: Database["public"]['Enums']["risk_flag_status"],"changed_by"?: string,"reason"?: string | null,"created_at"?: string
                  }
                  Relationships: []
                },"platform_config_definitions": {
                  Row: {
                    "key": string,"category": Database["public"]['Enums']["config_category"],"value_type": Database["public"]['Enums']["config_value_type"],"description": string,"default_value": Json,"validation_rules": Json,"requires_approval": boolean,"requires_effective_date": boolean,"can_edit_in_production": boolean,"unit": string | null,"created_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "key": string,"category": Database["public"]['Enums']["config_category"],"value_type": Database["public"]['Enums']["config_value_type"],"description": string,"default_value": Json,"validation_rules"?: Json,"requires_approval"?: boolean,"requires_effective_date"?: boolean,"can_edit_in_production"?: boolean,"unit"?: string | null,"created_at"?: string
                  }
                  Update: {
                    "key"?: string,"category"?: Database["public"]['Enums']["config_category"],"value_type"?: Database["public"]['Enums']["config_value_type"],"description"?: string,"default_value"?: Json,"validation_rules"?: Json,"requires_approval"?: boolean,"requires_effective_date"?: boolean,"can_edit_in_production"?: boolean,"unit"?: string | null,"created_at"?: string
                  }
                  Relationships: []
                },"platform_config_versions": {
                  Row: {
                    "id": string,"config_key": string,"version_number": number,"value": Json,"status": Database["public"]['Enums']["config_status"],"effective_from": string,"effective_to": string | null,"change_reason": string,"created_by": string,"submitted_at": string | null,"approved_by": string | null,"approved_at": string | null,"rejected_by": string | null,"rejected_at": string | null,"rejection_reason": string | null,"created_at": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "id"?: string,"config_key": string,"version_number"?: number,"value": Json,"status"?: Database["public"]['Enums']["config_status"],"effective_from"?: string,"effective_to"?: string | null,"change_reason": string,"created_by": string,"submitted_at"?: string | null,"approved_by"?: string | null,"approved_at"?: string | null,"rejected_by"?: string | null,"rejected_at"?: string | null,"rejection_reason"?: string | null,"created_at"?: string,"updated_at"?: string
                  }
                  Update: {
                    "id"?: string,"config_key"?: string,"version_number"?: number,"value"?: Json,"status"?: Database["public"]['Enums']["config_status"],"effective_from"?: string,"effective_to"?: string | null,"change_reason"?: string,"created_by"?: string,"submitted_at"?: string | null,"approved_by"?: string | null,"approved_at"?: string | null,"rejected_by"?: string | null,"rejected_at"?: string | null,"rejection_reason"?: string | null,"created_at"?: string,"updated_at"?: string
                  }
                  Relationships: []
                }
          }
          Views: {
            [_ in never]: never
          }
          Functions: {
            "accept_assignment":
{ Args: { "p_assignment_id": string }; Returns: string
                           },
            "reject_assignment":
{ Args: { "p_assignment_id": string,"p_reason": string }; Returns: string
                           },
            "submit_property_for_verification":
{ Args: { "p_property_id": string }; Returns: string
                           },
            "approve_property_agent_assignment":
{ Args: { "p_assignment_id": string }; Returns: string
                           },
            "revoke_property_agent_assignment":
{ Args: { "p_assignment_id": string,"p_reason"?: string | null }; Returns: string
                           },
            "can_invite_agent":
{ Args: { "p_agent_user_id": string,"p_property_id": string }; Returns: boolean
                           },
            "create_property_agent_assignment":
{ Args: { "p_agent_user_id": string,"p_expires_at": string | null,"p_property_id": string,"p_scope": Database["public"]["Enums"]["assignment_scope"],"p_starts_at": string }; Returns: string
                           },
            "can_manage_property":
{ Args: { "p_property_id": string,"p_user": string }; Returns: boolean
                           },
"create_property_with_ownership":
{ Args: { "p_address"?: string,"p_city_id"?: string,"p_contact_phone"?: string,"p_description"?: string,"p_house_rules"?: string,"p_name": string,"p_neighbourhood_id"?: string,"p_property_type": Database["public"]['Enums']["property_type"],"p_state_id"?: string,"p_university_id"?: string }; Returns: string
                           },
"has_active_assignment":
{ Args: { "p_property_id": string,"p_user": string }; Returns: boolean
                           },
"has_permission":
{ Args: { "p_permission"?: string,"p_user"?: string }; Returns: boolean
                           },
"has_role":
{ Args: { "p_role"?: string,"p_user"?: string }; Returns: boolean
                           },
"get_public_review_aggregate":
{ Args: { "p_property_id"?: string | null }; Returns: { "avg_rating": number,"review_count": number }[]
                           },
"run_financial_reconciliation":
{ Args: Record<PropertyKey, never>; Returns: { "issue_type": string,"issue_count": number,"sample_detail": Json }[]
                           },
"is_account_active":
{ Args: { "p_user"?: string }; Returns: boolean
                           },
"is_verified":
{ Args: { "p_type": string,"p_user": string }; Returns: boolean
                           },
"log_audit_event":
{ Args: { "p_action": string,"p_actor_user_id"?: string,"p_metadata"?: Json,"p_resource_id"?: string,"p_resource_type"?: string,"p_severity"?: Database["public"]['Enums']["audit_severity"] }; Returns: string
                           },
"owns_property":
{ Args: { "p_property_id": string,"p_user": string }; Returns: boolean
                           },
"reconcile_pending_image_deletions":
{ Args: Record<PropertyKey, never>; Returns: number
                           },
"assign_role":
{ Args: { "p_target_user": string,"p_role_name": string,"p_reason": string }; Returns: string
                           },
"revoke_role":
{ Args: { "p_target_user": string,"p_role_name": string,"p_reason": string }; Returns: string
                           },
"resubmit_verification_case":
{ Args: { "p_case_id": string }; Returns: string
                           },
"submit_verification_case":
{ Args: { "p_case_id": string }; Returns: string
                           },
"get_booking_pricing":
{ Args: { "p_unit_id": string,"p_check_in"?: string,"p_check_out"?: string,"p_rental_period"?: Database["public"]['Enums']["rental_period"],"p_student_id"?: string }; Returns: { rent_kobo: number,service_fee_kobo: number,finding_fee_kobo: number,legal_fee_kobo: number,caution_fee_kobo: number,total_kobo: number,currency: string,rental_period: Database["public"]['Enums']["rental_period"],service_fee_rate_pct: number,finding_fee_rate_pct: number,referrer_user_id: string | null,fee_rule_version: string }[]
                           },
"create_booking":
{ Args: { "p_unit_id": string,"p_property_id": string,"p_check_in": string,"p_check_out": string,"p_rental_period"?: Database["public"]['Enums']["rental_period"],"p_idempotency_key"?: string,"p_request_hash"?: string,"p_hold_minutes"?: number }; Returns: string
                           },
"cancel_booking":
{ Args: { "p_booking_id": string,"p_reason": string }; Returns: string
                           },
"landlord_check_in":
{ Args: { "p_booking_id": string }; Returns: string
                           },
"landlord_check_out":
{ Args: { "p_booking_id": string }; Returns: string
                           },
"expire_hold":
{ Args: { "p_booking_id": string }; Returns: string
                           },
"create_payment_attempt":
{ Args: { "p_booking_id": string }; Returns: { attempt_id: string,reference: string,amount_kobo: number,currency: string,student_email: string }[]
                           },
"process_verified_payment":
{ Args: { "p_attempt_id": string,"p_provider_data": Json }; Returns: string
                           },
"record_payment_failure":
{ Args: { "p_attempt_id": string,"p_failure_reason": string,"p_provider_data"?: Json }; Returns: string
                           },
"allocate_booking_finances":
{ Args: { "p_booking_id": string }; Returns: string
                           },
"get_user_balance":
{ Args: { "p_user_id": string,"p_party_type": Database["public"]['Enums']["payout_party_type"] }; Returns: { gross_allocated_kobo: number,pending_payout_kobo: number,approved_payout_kobo: number,paid_kobo: number,available_kobo: number }[]
                           },
"get_referrer_ledger_entries":
{ Args: { "p_limit"?: number }; Returns: { id: string,entry_type: string,account_code: string,debit_kobo: number,credit_kobo: number,currency: string,description: string | null,created_at: string,effective_at: string,booking_id: string | null }[]
                           },
"request_payout":
{ Args: { "p_amount_kobo": number,"p_party_type": Database["public"]['Enums']["payout_party_type"],"p_bank_account_ref"?: string,"p_notes"?: string }; Returns: string
                           },
"approve_payout_request":
{ Args: { "p_payout_id": string }; Returns: string
                           },
"reject_payout_request":
{ Args: { "p_payout_id": string,"p_reason": string }; Returns: string
                           },
"cancel_payout_request":
{ Args: { "p_payout_id": string,"p_reason": string }; Returns: string
                           },
"approve_refund_request":
{ Args: { "p_refund_id": string,"p_reason": string }; Returns: string
                           },
"reject_refund_request":
{ Args: { "p_refund_id": string,"p_reason": string }; Returns: string
                           },
"has_verified_mfa":
{ Args: { "p_user"?: string }; Returns: boolean
                           },
"has_assignment_with_scope":
{ Args: { "p_user": string,"p_property_id": string,"p_required_scope": Database["public"]['Enums']["assignment_scope"] }; Returns: boolean
                           },
"create_conversation":
{ Args: { "p_property_id": string,"p_subject"?: string }; Returns: string
                           },
"send_message":
{ Args: { "p_conversation_id": string,"p_body": string }; Returns: string
                           },
"mark_conversation_read":
{ Args: { "p_conversation_id": string }; Returns: void
                           },
"submit_review":
{ Args: { "p_property_id": string,"p_booking_id": string,"p_rating": number,"p_title"?: string,"p_body"?: string }; Returns: string
                           },
"respond_to_review":
{ Args: { "p_review_id": string,"p_body": string }; Returns: string
                           },
"report_review":
{ Args: { "p_review_id": string,"p_reason": string }; Returns: string
                           },
"moderate_review":
{ Args: { "p_review_id": string,"p_new_status": Database["public"]['Enums']["review_status"],"p_reason": string }; Returns: void
                           },
"resolve_review_report":
{ Args: { "p_report_id": string,"p_status": Database["public"]['Enums']["review_report_status"],"p_resolution_note"?: string }; Returns: void
                           },
"claim_outbox_events":
{ Args: { "p_limit"?: number,"p_lease_seconds"?: number }; Returns: { id: string,event_type: string,resource_type: string,resource_id: string,recipient_id: string,payload: Json,attempt_count: number }[]
                           },
"complete_outbox_event":
{ Args: { "p_event_id": string }; Returns: void
                           },
"fail_outbox_event":
{ Args: { "p_event_id": string,"p_error_message": string,"p_max_attempts"?: number }; Returns: void
                           },
"recover_stalled_outbox_events":
{ Args: Record<PropertyKey, never>; Returns: number
                           },
"self_profile_id":
{ Args: Record<PropertyKey, never>; Returns: string
                           },
"create_ticket":
{ Args: { "p_subject": string,"p_description": string,"p_category": Database["public"]['Enums']["ticket_category"],"p_priority"?: Database["public"]['Enums']["ticket_priority"],"p_requester_role"?: string,"p_booking_id"?: string,"p_payment_attempt_id"?: string,"p_property_id"?: string,"p_review_id"?: string,"p_verification_case_id"?: string }; Returns: string
                           },
"add_ticket_message":
{ Args: { "p_ticket_id": string,"p_body": string,"p_visibility"?: Database["public"]['Enums']["ticket_message_visibility"] }; Returns: string
                           },
"assign_ticket":
{ Args: { "p_ticket_id": string,"p_assigned_to": string,"p_reason"?: string }; Returns: void
                           },
"change_ticket_status":
{ Args: { "p_ticket_id": string,"p_new_status": Database["public"]['Enums']["ticket_status"],"p_reason"?: string }; Returns: void
                           },
"register_ticket_attachment":
{ Args: { "p_ticket_id": string,"p_storage_path": string,"p_file_name": string,"p_content_type": string,"p_size_bytes": number }; Returns: string
                           },
"is_ticket_participant":
{ Args: { "p_user": string,"p_ticket_id": string }; Returns: boolean
                           },
"create_risk_flag":
{ Args: { "p_category": Database["public"]['Enums']["risk_flag_category"],"p_severity": Database["public"]['Enums']["risk_severity"],"p_title": string,"p_description": string,"p_subject_type": string,"p_subject_id"?: string,"p_evidence"?: Json }; Returns: string
                           },
"add_risk_note":
{ Args: { "p_flag_id": string,"p_body": string,"p_visibility"?: Database["public"]['Enums']["risk_note_visibility"] }; Returns: string
                           },
"change_risk_flag_status":
{ Args: { "p_flag_id": string,"p_new_status": Database["public"]['Enums']["risk_flag_status"],"p_reason"?: string,"p_assigned_to"?: string }; Returns: void
                           },
"get_active_config_value":
{ Args: { "p_config_key": string }; Returns: Json
                           },
"create_config_draft":
{ Args: { "p_config_key": string,"p_value": Json,"p_change_reason": string,"p_effective_from"?: string }; Returns: string
                           },
"submit_config_for_approval":
{ Args: { "p_version_id": string }; Returns: void
                           },
"approve_config_version":
{ Args: { "p_version_id": string }; Returns: void
                           },
"reject_config_version":
{ Args: { "p_version_id": string,"p_rejection_reason": string }; Returns: void
                           },
"activate_scheduled_config":
{ Args: { "p_version_id": string }; Returns: void
                           },
"mark_message_delivered":
{ Args: { "p_message_id": string }; Returns: void
                           },
"mark_message_read":
{ Args: { "p_message_id": string }; Returns: void
                           },
"create_agent_conversation":
{ Args: { "p_property_id": string,"p_student_id": string,"p_subject"?: string }; Returns: string
                           },
"approve_verification_case_atomic":
{ Args: { "p_case_id": string,"p_decision_notes"?: string }; Returns: void
                           },
"decide_verification_case_atomic":
{ Args: { "p_case_id": string,"p_decision": Database["public"]["Enums"]["verification_decision"],"p_decision_notes"?: string }; Returns: Database["public"]["Enums"]["verification_status"]
                           },
"get_property_review_aggregate":
{ Args: { "p_property_id": string }; Returns: { avg_rating: number, review_count: number }[]
                           },
"edit_review":
{ Args: { "p_review_id": string,"p_rating"?: number,"p_title"?: string,"p_body"?: string }; Returns: void
                           },
"scan_risk_indicators":
{ Args: Record<PropertyKey, never>; Returns: number
                           }
          }
          Enums: {
            "account_status": "pending_verification"|"active"|"suspended"|"deactivated"|"banned","assignment_scope": "listing_agent"|"property_manager"|"full_authorized_manager","assignment_status": "pending"|"approved"|"rejected"|"expired"|"revoked","audit_event_type": "user.login"|"user.logout"|"user.profile_update"|"user.password_change"|"user.preferences_update"|"user.account_deletion_requested"|"role.assigned"|"role.revoked"|"account.suspended"|"account.reinstated"|"account.banned"|"verification.submitted"|"verification.approved"|"verification.rejected"|"property.created"|"property.updated"|"property.published"|"property.suspended"|"ownership.created"|"ownership.transferred"|"assignment.created"|"assignment.approved"|"assignment.revoked"|"payment.initiated"|"payment.confirmed"|"payment.failed"|"refund.requested"|"refund.approved"|"refund.processed"|"payout.requested"|"payout.approved"|"payout.processed"|"permission.granted"|"permission.revoked"|"booking.created"|"booking.cancelled"|"booking.checked_in"|"booking.checked_out"|"hold.created"|"hold.expired"|"payment.attempt_created"|"payment.initialized"|"payment.success"|"payment.failed"|"payment.late_success"|"payment.mismatch"|"finance.allocated"|"finance.payout_requested"|"finance.payout_approved"|"finance.payout_rejected"|"finance.payout_cancelled"|"finance.reconciliation_exception","payment_status": "initialized"|"pending"|"processing"|"success"|"failed"|"abandoned"|"reversed","reconciliation_status": "ok"|"amount_mismatch"|"currency_mismatch"|"late_payment"|"unit_unavailable"|"duplicate_success"|"unknown_reference"|"provider_verification_failed","booking_status": "draft"|"pending_payment"|"payment_processing"|"confirmed"|"checked_in"|"occupied"|"checked_out"|"completed"|"cancelled"|"expired","booking_status_source": "student_api"|"landlord_api"|"agent_api"|"system"|"rpc","rental_period": "annual"|"quarterly"|"semester"|"monthly","ledger_entry_type": "payment_received"|"booking_allocation"|"service_fee_revenue"|"finding_fee_attribution"|"landlord_payable"|"referrer_payable"|"caution_fee_liability"|"legal_fee_allocation"|"payout_request"|"payout_approval"|"payout_rejection"|"payout_execution"|"reversal"|"adjustment"|"refund_liability","account_type": "asset"|"liability"|"revenue"|"expense"|"equity","payout_status": "pending"|"approved"|"rejected"|"cancelled"|"executed","payout_party_type": "landlord"|"referrer","audit_severity": "info"|"warning"|"critical","media_deletion_status": "active"|"pending_deletion","media_type": "image"|"video"|"panorama","property_document_type": "ownership"|"management_authority"|"incorporation"|"tax_clearance"|"inspection_report"|"other","property_status": "draft"|"pending_verification"|"verified"|"rejected"|"published"|"unpublished"|"archived"|"suspended","property_type": "hostel_block"|"apartment_building"|"terrace_house"|"detached_house"|"self_contain_block"|"shared_house","referral_attribution_source": "registration_link"|"manual_attribution"|"admin_attribution","referral_status": "pending"|"qualified"|"disqualified"|"locked","role_assignment_status": "pending"|"active"|"revoked","unit_status": "available"|"held"|"occupied"|"maintenance"|"off_market","unit_type": "single_room"|"self_contain"|"shared_room"|"bed_space"|"apartment"|"studio","university_type": "federal"|"state"|"private","verification_decision": "approved"|"rejected"|"resubmission_required"|"additional_documents_required","verification_entity_type": "student"|"landlord"|"agent"|"property","verification_evidence_type": "identity"|"address"|"ownership"|"management_authority"|"incorporation"|"tax_clearance"|"inspection_report"|"student_id","verification_status": "not_submitted"|"pending"|"under_review"|"approved"|"rejected"|"resubmission_required"|"expired","conversation_type": "student_landlord"|"student_agent","message_status": "sent"|"delivered"|"read","review_status": "draft"|"published"|"hidden"|"removed","review_report_status": "pending"|"reviewed"|"dismissed"|"actioned","outbox_status": "pending"|"processing"|"delivered"|"failed","ticket_status": "open"|"assigned"|"in_progress"|"waiting_for_user"|"escalated"|"resolved"|"closed"|"reopened","ticket_category": "account_access"|"property_listing"|"booking_reservation"|"payment_enquiry"|"refund_enquiry"|"verification"|"safety_urgent"|"technical_issue"|"general_enquiry","ticket_priority": "low"|"normal"|"high"|"urgent","ticket_message_visibility": "public"|"internal","risk_flag_status": "open"|"investigating"|"escalated"|"resolved"|"dismissed","risk_flag_category": "payment_failure"|"duplicate_payment"|"amount_mismatch"|"booking_anomaly"|"payout_anomaly"|"verification_failure"|"reconciliation_anomaly"|"support_complaint"|"unusual_activity"|"other","risk_severity": "low"|"medium"|"high"|"critical","risk_note_visibility": "public"|"internal","config_category": "financial"|"booking"|"platform"|"notification"|"operational"|"feature_flag","config_value_type": "number"|"integer"|"string"|"boolean"|"json","config_status": "draft"|"pending_approval"|"approved"|"active"|"retired"|"rejected"
          }
          CompositeTypes: {
            [_ in never]: never
          }
        }
}

type DatabaseWithoutInternals = Omit<Database, '__InternalSupabase'>

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
  ? (DefaultSchema["Tables"] & DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
      Row: infer R
    }
    ? R
    : never
  : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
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
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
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
  EnumName extends DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never = never
> = DefaultSchemaEnumNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
  ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
  : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never = never
> = PublicCompositeTypeNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
  ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
  : never

export const Constants = {
  "public": {
          Enums: {
            "account_status": ["pending_verification", "active", "suspended", "deactivated", "banned"],"assignment_scope": ["listing_agent", "property_manager", "full_authorized_manager"],"assignment_status": ["pending", "approved", "rejected", "expired", "revoked"],"audit_event_type": ["user.login", "user.logout", "user.profile_update", "user.password_change", "user.preferences_update", "user.account_deletion_requested", "role.assigned", "role.revoked", "account.suspended", "account.reinstated", "account.banned", "verification.submitted", "verification.approved", "verification.rejected", "property.created", "property.updated", "property.published", "property.suspended", "ownership.created", "ownership.transferred", "assignment.created", "assignment.approved", "assignment.revoked", "payment.initiated", "payment.confirmed", "payment.failed", "refund.requested", "refund.approved", "refund.processed", "payout.requested", "payout.approved", "payout.processed", "permission.granted", "permission.revoked"],"audit_severity": ["info", "warning", "critical"],"media_deletion_status": ["active", "pending_deletion"],"media_type": ["image", "video", "panorama"],"property_document_type": ["ownership", "management_authority", "incorporation", "tax_clearance", "inspection_report", "other"],"property_status": ["draft", "pending_verification", "verified", "rejected", "published", "unpublished", "archived", "suspended"],"property_type": ["hostel_block", "apartment_building", "terrace_house", "detached_house", "self_contain_block", "shared_house"],"referral_attribution_source": ["registration_link", "manual_attribution", "admin_attribution"],"referral_status": ["pending", "qualified", "disqualified", "locked"],"role_assignment_status": ["pending", "active", "revoked"],"unit_status": ["available", "held", "occupied", "maintenance", "off_market"],"unit_type": ["single_room", "self_contain", "shared_room", "bed_space", "apartment", "studio"],"university_type": ["federal", "state", "private"],"verification_decision": ["approved", "rejected", "resubmission_required", "additional_documents_required"],"verification_entity_type": ["student", "landlord", "agent", "property"],"verification_evidence_type": ["identity", "address", "ownership", "management_authority", "incorporation", "tax_clearance", "inspection_report", "student_id"],"verification_status": ["not_submitted", "pending", "under_review", "approved", "rejected", "resubmission_required", "expired"]
          }
        }
} as const
