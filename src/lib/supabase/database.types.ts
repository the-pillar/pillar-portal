export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  public: {
    Tables: {
      accomplishment_reports: {
        Row: {
          created_at: string
          created_by: string | null
          desk_id: string | null
          file_mime: string
          file_name: string
          file_path: string
          file_size: number
          file_uploaded_at: string
          file_version: number
          id: string
          member_id: string
          position_ids: string[]
          revision_note: string | null
          revision_note_at: string | null
          revision_note_by: string | null
          status: Database["public"]["Enums"]["report_status"]
          submitted_at: string
          term_id: string
          updated_at: string
          updated_by: string | null
        }
        Insert: {
          created_at?: string
          created_by?: string | null
          desk_id?: string | null
          file_mime: string
          file_name: string
          file_path: string
          file_size: number
          file_uploaded_at?: string
          file_version?: number
          id?: string
          member_id: string
          position_ids?: string[]
          revision_note?: string | null
          revision_note_at?: string | null
          revision_note_by?: string | null
          status?: Database["public"]["Enums"]["report_status"]
          submitted_at?: string
          term_id: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          created_at?: string
          created_by?: string | null
          desk_id?: string | null
          file_mime?: string
          file_name?: string
          file_path?: string
          file_size?: number
          file_uploaded_at?: string
          file_version?: number
          id?: string
          member_id?: string
          position_ids?: string[]
          revision_note?: string | null
          revision_note_at?: string | null
          revision_note_by?: string | null
          status?: Database["public"]["Enums"]["report_status"]
          submitted_at?: string
          term_id?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "accomplishment_reports_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "member_directory"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "accomplishment_reports_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "members"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "accomplishment_reports_desk_id_fkey"
            columns: ["desk_id"]
            isOneToOne: false
            referencedRelation: "desks"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "accomplishment_reports_member_id_fkey"
            columns: ["member_id"]
            isOneToOne: false
            referencedRelation: "member_directory"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "accomplishment_reports_member_id_fkey"
            columns: ["member_id"]
            isOneToOne: false
            referencedRelation: "members"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "accomplishment_reports_revision_note_by_fkey"
            columns: ["revision_note_by"]
            isOneToOne: false
            referencedRelation: "member_directory"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "accomplishment_reports_revision_note_by_fkey"
            columns: ["revision_note_by"]
            isOneToOne: false
            referencedRelation: "members"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "accomplishment_reports_term_id_fkey"
            columns: ["term_id"]
            isOneToOne: false
            referencedRelation: "terms"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "accomplishment_reports_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "member_directory"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "accomplishment_reports_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "members"
            referencedColumns: ["id"]
          },
        ]
      }
      activity: {
        Row: {
          action: string
          actor_id: string | null
          created_at: string
          entity_id: string
          entity_type: string
          id: string
          op_id: string
        }
        Insert: {
          action: string
          actor_id?: string | null
          created_at?: string
          entity_id: string
          entity_type: string
          id?: string
          op_id: string
        }
        Update: {
          action?: string
          actor_id?: string | null
          created_at?: string
          entity_id?: string
          entity_type?: string
          id?: string
          op_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "activity_actor_id_fkey"
            columns: ["actor_id"]
            isOneToOne: false
            referencedRelation: "member_directory"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "activity_actor_id_fkey"
            columns: ["actor_id"]
            isOneToOne: false
            referencedRelation: "members"
            referencedColumns: ["id"]
          },
        ]
      }
      assignment_reasons: {
        Row: {
          assignment_id: string
          created_at: string
          reason: string
          updated_at: string
        }
        Insert: {
          assignment_id: string
          created_at?: string
          reason: string
          updated_at?: string
        }
        Update: {
          assignment_id?: string
          created_at?: string
          reason?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "assignment_reasons_assignment_id_fkey"
            columns: ["assignment_id"]
            isOneToOne: true
            referencedRelation: "task_assignments"
            referencedColumns: ["id"]
          },
        ]
      }
      desks: {
        Row: {
          id: string
          name: string
          production_role: Database["public"]["Enums"]["production_role"]
          sort_order: number
        }
        Insert: {
          id: string
          name: string
          production_role: Database["public"]["Enums"]["production_role"]
          sort_order: number
        }
        Update: {
          id?: string
          name?: string
          production_role?: Database["public"]["Enums"]["production_role"]
          sort_order?: number
        }
        Relationships: []
      }
      email_outbox: {
        Row: {
          attempt_count: number
          created_at: string
          dedupe_key: string
          error: string | null
          id: string
          kind: Database["public"]["Enums"]["email_kind"]
          payload: Json
          priority: number
          provider_attempted_at: string | null
          provider_message_id: string | null
          recipient_address: string | null
          recipient_member_id: string
          requires_action: boolean
          sent_at: string | null
          status: Database["public"]["Enums"]["outbox_status"]
          task_id: string | null
          template: string
          updated_at: string
        }
        Insert: {
          attempt_count?: number
          created_at?: string
          dedupe_key: string
          error?: string | null
          id?: string
          kind: Database["public"]["Enums"]["email_kind"]
          payload?: Json
          priority: number
          provider_attempted_at?: string | null
          provider_message_id?: string | null
          recipient_address?: string | null
          recipient_member_id: string
          requires_action?: boolean
          sent_at?: string | null
          status?: Database["public"]["Enums"]["outbox_status"]
          task_id?: string | null
          template: string
          updated_at?: string
        }
        Update: {
          attempt_count?: number
          created_at?: string
          dedupe_key?: string
          error?: string | null
          id?: string
          kind?: Database["public"]["Enums"]["email_kind"]
          payload?: Json
          priority?: number
          provider_attempted_at?: string | null
          provider_message_id?: string | null
          recipient_address?: string | null
          recipient_member_id?: string
          requires_action?: boolean
          sent_at?: string | null
          status?: Database["public"]["Enums"]["outbox_status"]
          task_id?: string | null
          template?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "email_outbox_recipient_member_id_fkey"
            columns: ["recipient_member_id"]
            isOneToOne: false
            referencedRelation: "member_directory"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "email_outbox_recipient_member_id_fkey"
            columns: ["recipient_member_id"]
            isOneToOne: false
            referencedRelation: "members"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "email_outbox_task_id_fkey"
            columns: ["task_id"]
            isOneToOne: false
            referencedRelation: "tasks"
            referencedColumns: ["id"]
          },
        ]
      }
      email_webhook_events: {
        Row: {
          event_type: string
          outbox_id: string | null
          received_at: string
          svix_id: string
        }
        Insert: {
          event_type: string
          outbox_id?: string | null
          received_at?: string
          svix_id: string
        }
        Update: {
          event_type?: string
          outbox_id?: string | null
          received_at?: string
          svix_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "email_webhook_events_outbox_id_fkey"
            columns: ["outbox_id"]
            isOneToOne: false
            referencedRelation: "email_outbox"
            referencedColumns: ["id"]
          },
        ]
      }
      error_events: {
        Row: {
          code: string
          digest: string | null
          entity_id: string | null
          entity_type: string | null
          id: number
          occurred_at: string
          route: string
        }
        Insert: {
          code: string
          digest?: string | null
          entity_id?: string | null
          entity_type?: string | null
          id?: never
          occurred_at?: string
          route: string
        }
        Update: {
          code?: string
          digest?: string | null
          entity_id?: string | null
          entity_type?: string | null
          id?: never
          occurred_at?: string
          route?: string
        }
        Relationships: []
      }
      job_runs: {
        Row: {
          detail: Json | null
          finished_at: string | null
          id: number
          job: string
          run_id: number | null
          started_at: string
          status: Database["public"]["Enums"]["job_status"] | null
          step: string | null
        }
        Insert: {
          detail?: Json | null
          finished_at?: string | null
          id?: never
          job: string
          run_id?: number | null
          started_at?: string
          status?: Database["public"]["Enums"]["job_status"] | null
          step?: string | null
        }
        Update: {
          detail?: Json | null
          finished_at?: string | null
          id?: never
          job?: string
          run_id?: number | null
          started_at?: string
          status?: Database["public"]["Enums"]["job_status"] | null
          step?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "job_runs_run_id_fkey"
            columns: ["run_id"]
            isOneToOne: false
            referencedRelation: "job_runs"
            referencedColumns: ["id"]
          },
        ]
      }
      member_onboarding: {
        Row: {
          checklist_done_at: string | null
          copied_task_at: string | null
          first_run_closed_at: string | null
          first_run_shown_at: string | null
          member_id: string
          tour_seen_at: string | null
        }
        Insert: {
          checklist_done_at?: string | null
          copied_task_at?: string | null
          first_run_closed_at?: string | null
          first_run_shown_at?: string | null
          member_id: string
          tour_seen_at?: string | null
        }
        Update: {
          checklist_done_at?: string | null
          copied_task_at?: string | null
          first_run_closed_at?: string | null
          first_run_shown_at?: string | null
          member_id?: string
          tour_seen_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "member_onboarding_member_id_fkey"
            columns: ["member_id"]
            isOneToOne: true
            referencedRelation: "member_directory"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "member_onboarding_member_id_fkey"
            columns: ["member_id"]
            isOneToOne: true
            referencedRelation: "members"
            referencedColumns: ["id"]
          },
        ]
      }
      member_positions: {
        Row: {
          is_primary: boolean
          member_id: string
          position: string
        }
        Insert: {
          is_primary?: boolean
          member_id: string
          position: string
        }
        Update: {
          is_primary?: boolean
          member_id?: string
          position?: string
        }
        Relationships: [
          {
            foreignKeyName: "member_positions_member_id_fkey"
            columns: ["member_id"]
            isOneToOne: false
            referencedRelation: "member_directory"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "member_positions_member_id_fkey"
            columns: ["member_id"]
            isOneToOne: false
            referencedRelation: "members"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "member_positions_position_fkey"
            columns: ["position"]
            isOneToOne: false
            referencedRelation: "positions"
            referencedColumns: ["id"]
          },
        ]
      }
      members: {
        Row: {
          avatar_url: string | null
          created_at: string
          deactivated_at: string | null
          declined_at: string | null
          email: string
          google_name: string | null
          id: string
          name: string
          role: Database["public"]["Enums"]["member_role"]
          updated_at: string
          updated_by: string | null
        }
        Insert: {
          avatar_url?: string | null
          created_at?: string
          deactivated_at?: string | null
          declined_at?: string | null
          email: string
          google_name?: string | null
          id: string
          name: string
          role?: Database["public"]["Enums"]["member_role"]
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          avatar_url?: string | null
          created_at?: string
          deactivated_at?: string | null
          declined_at?: string | null
          email?: string
          google_name?: string | null
          id?: string
          name?: string
          role?: Database["public"]["Enums"]["member_role"]
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "members_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "member_directory"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "members_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "members"
            referencedColumns: ["id"]
          },
        ]
      }
      positions: {
        Row: {
          approves_any_task: boolean
          desk_id: string | null
          heads_desk_id: string | null
          heads_section_id: string | null
          id: string
          is_board: boolean
          is_top_editor: boolean
          report_title: string
          sort_order: number
          title: string
        }
        Insert: {
          approves_any_task?: boolean
          desk_id?: string | null
          heads_desk_id?: string | null
          heads_section_id?: string | null
          id: string
          is_board?: boolean
          is_top_editor?: boolean
          report_title: string
          sort_order: number
          title: string
        }
        Update: {
          approves_any_task?: boolean
          desk_id?: string | null
          heads_desk_id?: string | null
          heads_section_id?: string | null
          id?: string
          is_board?: boolean
          is_top_editor?: boolean
          report_title?: string
          sort_order?: number
          title?: string
        }
        Relationships: [
          {
            foreignKeyName: "positions_desk_id_fkey"
            columns: ["desk_id"]
            isOneToOne: false
            referencedRelation: "desks"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "positions_heads_desk_id_fkey"
            columns: ["heads_desk_id"]
            isOneToOne: false
            referencedRelation: "desks"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "positions_heads_section_id_fkey"
            columns: ["heads_section_id"]
            isOneToOne: false
            referencedRelation: "sections"
            referencedColumns: ["id"]
          },
        ]
      }
      report_exports: {
        Row: {
          export_id: string
          exported_at: string
          exported_by: string
          file_version: number
          report_id: string
        }
        Insert: {
          export_id: string
          exported_at?: string
          exported_by: string
          file_version: number
          report_id: string
        }
        Update: {
          export_id?: string
          exported_at?: string
          exported_by?: string
          file_version?: number
          report_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "report_exports_exported_by_fkey"
            columns: ["exported_by"]
            isOneToOne: false
            referencedRelation: "member_directory"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "report_exports_exported_by_fkey"
            columns: ["exported_by"]
            isOneToOne: false
            referencedRelation: "members"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "report_exports_report_id_fkey"
            columns: ["report_id"]
            isOneToOne: false
            referencedRelation: "accomplishment_reports"
            referencedColumns: ["id"]
          },
        ]
      }
      sections: {
        Row: {
          id: string
          name: string
          sort_order: number
        }
        Insert: {
          id: string
          name: string
          sort_order: number
        }
        Update: {
          id?: string
          name?: string
          sort_order?: number
        }
        Relationships: []
      }
      task_assignments: {
        Row: {
          created_at: string
          id: string
          member_id: string
          role: Database["public"]["Enums"]["production_role"]
          state: Database["public"]["Enums"]["slot_state"]
          task_id: string
          updated_at: string
          updated_by: string | null
        }
        Insert: {
          created_at?: string
          id?: string
          member_id: string
          role: Database["public"]["Enums"]["production_role"]
          state?: Database["public"]["Enums"]["slot_state"]
          task_id: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          created_at?: string
          id?: string
          member_id?: string
          role?: Database["public"]["Enums"]["production_role"]
          state?: Database["public"]["Enums"]["slot_state"]
          task_id?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "task_assignments_member_id_fkey"
            columns: ["member_id"]
            isOneToOne: false
            referencedRelation: "member_directory"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "task_assignments_member_id_fkey"
            columns: ["member_id"]
            isOneToOne: false
            referencedRelation: "members"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "task_assignments_task_id_fkey"
            columns: ["task_id"]
            isOneToOne: false
            referencedRelation: "tasks"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "task_assignments_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "member_directory"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "task_assignments_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "members"
            referencedColumns: ["id"]
          },
        ]
      }
      task_deliverable_links: {
        Row: {
          added_at: string
          added_by: string
          id: string
          seq: number
          slot_id: string
          url: string
        }
        Insert: {
          added_at?: string
          added_by: string
          id?: string
          seq?: never
          slot_id: string
          url: string
        }
        Update: {
          added_at?: string
          added_by?: string
          id?: string
          seq?: never
          slot_id?: string
          url?: string
        }
        Relationships: [
          {
            foreignKeyName: "task_deliverable_links_added_by_fkey"
            columns: ["added_by"]
            isOneToOne: false
            referencedRelation: "member_directory"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "task_deliverable_links_added_by_fkey"
            columns: ["added_by"]
            isOneToOne: false
            referencedRelation: "members"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "task_deliverable_links_slot_id_fkey"
            columns: ["slot_id"]
            isOneToOne: false
            referencedRelation: "task_assignments"
            referencedColumns: ["id"]
          },
        ]
      }
      tasks: {
        Row: {
          column: Database["public"]["Enums"]["task_column"]
          created_at: string
          created_by: string | null
          deleted_at: string | null
          description: string | null
          done_at: string | null
          due_at: string
          id: string
          moved_at: string
          moved_by: string | null
          owning_desk_id: string | null
          owning_section_id: string | null
          reference_urls: string[]
          revision_note: string | null
          revision_note_at: string | null
          revision_note_by: string | null
          title: string
          updated_at: string
          updated_by: string | null
        }
        Insert: {
          column?: Database["public"]["Enums"]["task_column"]
          created_at?: string
          created_by?: string | null
          deleted_at?: string | null
          description?: string | null
          done_at?: string | null
          due_at: string
          id?: string
          moved_at?: string
          moved_by?: string | null
          owning_desk_id?: string | null
          owning_section_id?: string | null
          reference_urls?: string[]
          revision_note?: string | null
          revision_note_at?: string | null
          revision_note_by?: string | null
          title: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          column?: Database["public"]["Enums"]["task_column"]
          created_at?: string
          created_by?: string | null
          deleted_at?: string | null
          description?: string | null
          done_at?: string | null
          due_at?: string
          id?: string
          moved_at?: string
          moved_by?: string | null
          owning_desk_id?: string | null
          owning_section_id?: string | null
          reference_urls?: string[]
          revision_note?: string | null
          revision_note_at?: string | null
          revision_note_by?: string | null
          title?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "tasks_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "member_directory"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tasks_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "members"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tasks_moved_by_fkey"
            columns: ["moved_by"]
            isOneToOne: false
            referencedRelation: "member_directory"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tasks_moved_by_fkey"
            columns: ["moved_by"]
            isOneToOne: false
            referencedRelation: "members"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tasks_owning_desk_id_fkey"
            columns: ["owning_desk_id"]
            isOneToOne: false
            referencedRelation: "desks"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tasks_owning_section_id_fkey"
            columns: ["owning_section_id"]
            isOneToOne: false
            referencedRelation: "sections"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tasks_revision_note_by_fkey"
            columns: ["revision_note_by"]
            isOneToOne: false
            referencedRelation: "member_directory"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tasks_revision_note_by_fkey"
            columns: ["revision_note_by"]
            isOneToOne: false
            referencedRelation: "members"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tasks_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "member_directory"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tasks_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "members"
            referencedColumns: ["id"]
          },
        ]
      }
      terms: {
        Row: {
          academic_year: string
          closes_at: string | null
          created_at: string
          created_by: string | null
          id: string
          is_current: boolean
          opens_at: string | null
          semester: Database["public"]["Enums"]["semester"]
          updated_at: string
          updated_by: string | null
        }
        Insert: {
          academic_year: string
          closes_at?: string | null
          created_at?: string
          created_by?: string | null
          id?: string
          is_current?: boolean
          opens_at?: string | null
          semester: Database["public"]["Enums"]["semester"]
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          academic_year?: string
          closes_at?: string | null
          created_at?: string
          created_by?: string | null
          id?: string
          is_current?: boolean
          opens_at?: string | null
          semester?: Database["public"]["Enums"]["semester"]
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "terms_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "member_directory"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "terms_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "members"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "terms_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "member_directory"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "terms_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "members"
            referencedColumns: ["id"]
          },
        ]
      }
      upload_intents: {
        Row: {
          created_at: string
          declared_size: number
          declared_type: string
          expires_at: string
          file_mime: string | null
          file_name: string
          file_path: string | null
          file_size: number | null
          id: string
          owner_id: string
          purpose: Database["public"]["Enums"]["upload_purpose"]
          status: Database["public"]["Enums"]["upload_status"]
          term_id: string | null
        }
        Insert: {
          created_at?: string
          declared_size: number
          declared_type: string
          expires_at?: string
          file_mime?: string | null
          file_name: string
          file_path?: string | null
          file_size?: number | null
          id?: string
          owner_id: string
          purpose: Database["public"]["Enums"]["upload_purpose"]
          status?: Database["public"]["Enums"]["upload_status"]
          term_id?: string | null
        }
        Update: {
          created_at?: string
          declared_size?: number
          declared_type?: string
          expires_at?: string
          file_mime?: string | null
          file_name?: string
          file_path?: string | null
          file_size?: number | null
          id?: string
          owner_id?: string
          purpose?: Database["public"]["Enums"]["upload_purpose"]
          status?: Database["public"]["Enums"]["upload_status"]
          term_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "upload_intents_owner_id_fkey"
            columns: ["owner_id"]
            isOneToOne: false
            referencedRelation: "member_directory"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "upload_intents_owner_id_fkey"
            columns: ["owner_id"]
            isOneToOne: false
            referencedRelation: "members"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "upload_intents_term_id_fkey"
            columns: ["term_id"]
            isOneToOne: false
            referencedRelation: "terms"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      member_directory: {
        Row: {
          avatar_url: string | null
          id: string | null
          name: string | null
          positions: Json | null
        }
        Relationships: []
      }
    }
    Functions: {
      accept_report: {
        Args: { expected_file_version: number; report_id: string }
        Returns: undefined
      }
      add_deliverable_links: {
        Args: { slot_id: string; urls: string[] }
        Returns: undefined
      }
      approve_member: {
        Args: {
          member_id: string
          positions: string[]
          primary_position: string
        }
        Returns: undefined
      }
      authorize_upload: {
        Args: {
          declared_size: number
          declared_type: string
          file_name: string
          purpose: Database["public"]["Enums"]["upload_purpose"]
          target_id?: string
        }
        Returns: string
      }
      begin_job_run: { Args: { job: string }; Returns: number }
      can_create_report: { Args: never; Returns: boolean }
      can_create_task: { Args: never; Returns: boolean }
      check_session_idle: {
        Args: never
        Returns: {
          expired: boolean
          expires_at: string
        }[]
      }
      claim_email_batch: {
        Args: {
          confirmation_cap: number
          daily_limit: number
          max_rows: number
          monthly_limit: number
        }
        Returns: {
          attempt: number
          dedupe_key: string
          id: string
          kind: Database["public"]["Enums"]["email_kind"]
          payload: Json
          template: string
        }[]
      }
      count_reports_to_review: { Args: never; Returns: number }
      create_task: {
        Args: {
          description: string
          due_at: string
          owning_desk_id: string
          owning_section_id: string
          reference_urls: string[]
          slots: Json
          title: string
        }
        Returns: string
      }
      create_term: {
        Args: {
          academic_year: string
          semester: Database["public"]["Enums"]["semester"]
        }
        Returns: string
      }
      deactivate_member: { Args: { member_id: string }; Returns: undefined }
      decline_member: { Args: { member_id: string }; Returns: undefined }
      delete_task: {
        Args: { expected_updated_at: string; task_id: string }
        Returns: undefined
      }
      email_quota_status: {
        Args: {
          confirmation_cap: number
          daily_limit: number
          monthly_limit: number
        }
        Returns: {
          finishes_on: string
          limit_today: number
          provider_day: string
          queued: number
          sent_today: number
        }[]
      }
      end_job_run: {
        Args: {
          detail?: Json
          id: number
          status: Database["public"]["Enums"]["job_status"]
        }
        Returns: undefined
      }
      end_shared_session: { Args: never; Returns: undefined }
      enqueue_due_reminders: { Args: never; Returns: number }
      hand_back_slot: {
        Args: { reason?: string; slot_id: string }
        Returns: undefined
      }
      health_check: { Args: never; Returns: boolean }
      mark_done: { Args: { task_id: string }; Returns: undefined }
      mark_email_failed: {
        Args: { attempt: number; error: string; outbox_id: string }
        Returns: boolean
      }
      mark_email_sent: {
        Args: {
          attempt: number
          outbox_id: string
          provider_message_id: string
        }
        Returns: boolean
      }
      mark_shared_session: { Args: never; Returns: string }
      mark_upload_validated: {
        Args: { file_mime: string; file_size: number; upload_id: string }
        Returns: string
      }
      member_capabilities: {
        Args: { ids: string[] }
        Returns: {
          can_change_positions: boolean
          can_deactivate: boolean
          can_rename: boolean
          can_reset_mfa: boolean
          deactivate_blocked_by: string
          member_id: string
        }[]
      }
      member_open_slot_counts: {
        Args: never
        Returns: {
          member_id: string
          open_slots: number
        }[]
      }
      move_task: {
        Args: {
          expected_moved_at: string
          task_id: string
          to_column: Database["public"]["Enums"]["task_column"]
        }
        Returns: string
      }
      my_onboarding: {
        Args: never
        Returns: {
          approved_member: boolean
          checklist_done: boolean
          copied_task: boolean
          first_run_closed: boolean
          first_run_shown: boolean
          tour_and_checklist: boolean
          tour_seen: boolean
          two_factor: boolean
        }[]
      }
      my_open_slots: {
        Args: never
        Returns: {
          created_at: string
          id: string
          member_id: string
          role: Database["public"]["Enums"]["production_role"]
          state: Database["public"]["Enums"]["slot_state"]
          task_id: string
          updated_at: string
          updated_by: string | null
        }[]
        SetofOptions: {
          from: "*"
          to: "task_assignments"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      prepare_email_send: {
        Args: { attempt: number; outbox_id: string }
        Returns: {
          address: string
          outcome: string
        }[]
      }
      reassign_slot: {
        Args: {
          expected_updated_at: string
          member_id: string
          slot_id: string
        }
        Returns: undefined
      }
      record_email_event: {
        Args: {
          bounce_subtype: string
          bounce_type: string
          event_type: string
          provider_message_id: string
          svix_id: string
        }
        Returns: string
      }
      record_error_event: {
        Args: {
          code: string
          digest?: string
          entity_id?: string
          entity_type?: string
          route: string
        }
        Returns: undefined
      }
      record_job_step: {
        Args: {
          detail?: Json
          duration_ms: number
          run_id: number
          status: Database["public"]["Enums"]["job_status"]
          step: string
        }
        Returns: undefined
      }
      record_onboarding: {
        Args: { step: Database["public"]["Enums"]["onboarding_step"] }
        Returns: undefined
      }
      record_report_export: {
        Args: { file_versions: number[]; report_ids: string[] }
        Returns: string
      }
      record_report_file: {
        Args: { expected_file_version?: number; upload_id: string }
        Returns: string
      }
      remove_deliverable_link: { Args: { link_id: string }; Returns: boolean }
      renew_shared_session: { Args: never; Returns: string }
      reopen_task: { Args: { task_id: string }; Returns: undefined }
      report_capabilities: {
        Args: { ids: string[] }
        Returns: {
          can_replace: boolean
          report_id: string
        }[]
      }
      report_export_files: {
        Args: { ids: string[] }
        Returns: {
          academic_year: string
          desk_name: string
          file_mime: string
          file_path: string
          file_size: number
          file_version: number
          member_name: string
          report_id: string
          semester: Database["public"]["Enums"]["semester"]
        }[]
      }
      report_review_capabilities: {
        Args: { ids: string[] }
        Returns: {
          can_accept: boolean
          can_send_back: boolean
          report_id: string
        }[]
      }
      report_storage_status: {
        Args: never
        Returns: {
          average_bytes: number
          limit_bytes: number
          stored_reports: number
          used_bytes: number
        }[]
      }
      reset_first_run: { Args: never; Returns: undefined }
      reset_member_mfa: { Args: { member_id: string }; Returns: undefined }
      respond_to_slot: {
        Args: {
          reason?: string
          response: Database["public"]["Enums"]["slot_state"]
          slot_id: string
        }
        Returns: undefined
      }
      run_retention: { Args: never; Returns: Json }
      send_back_report: {
        Args: { expected_file_version: number; note: string; report_id: string }
        Returns: undefined
      }
      send_back_task: {
        Args: { note: string; task_id: string }
        Returns: undefined
      }
      set_member_name: {
        Args: { member_id: string; name: string }
        Returns: string
      }
      set_report_window: {
        Args: { closes_at: string; opens_at: string }
        Returns: undefined
      }
      sweep_shared_sessions: { Args: never; Returns: number }
      sweep_upload_intents: { Args: never; Returns: number }
      task_capabilities: {
        Args: { ids: string[] }
        Returns: {
          allowed_moves: Database["public"]["Enums"]["task_column"][]
          can_manage: boolean
          can_reassign: boolean
          can_remove_deliverables: boolean
          can_reopen: boolean
          can_review: boolean
          deliverable_add_slot_ids: string[]
          deliverable_remove_slot_ids: string[]
          hand_back_slot_ids: string[]
          respondable_slot_ids: string[]
          task_id: string
        }[]
      }
      update_member: {
        Args: {
          member_id: string
          positions: string[]
          primary_position: string
        }
        Returns: undefined
      }
      update_task: {
        Args: {
          description: string
          due_at: string
          reference_urls: string[]
          slots: Json
          task_id: string
          title: string
        }
        Returns: boolean
      }
    }
    Enums: {
      email_kind:
        | "reminder"
        | "decision"
        | "confirmation"
        | "status_code"
        | "report_notice"
        | "sent_back"
      job_status: "ok" | "failed" | "skipped"
      member_role: "pending" | "staff" | "editorial_admin"
      onboarding_step:
        | "tour_seen"
        | "copied_task"
        | "checklist_done"
        | "first_run_shown"
        | "first_run_closed"
      outbox_status:
        | "queued"
        | "sending"
        | "sent"
        | "failed"
        | "bounced"
        | "canceled"
        | "dropped"
      production_role:
        | "writer"
        | "layout_artist"
        | "cartoonist"
        | "photojournalist"
        | "broadcast_journalist"
        | "videojournalist"
      report_status: "submitted" | "accepted" | "needs_revision"
      semester: "1st_sem" | "2nd_sem"
      slot_state: "awaiting_response" | "on_it" | "needs_reassignment"
      task_column: "to_do" | "doing" | "for_review" | "done"
      upload_purpose: "report"
      upload_status: "authorized" | "validated" | "recorded"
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
      email_kind: [
        "reminder",
        "decision",
        "confirmation",
        "status_code",
        "report_notice",
        "sent_back",
      ],
      job_status: ["ok", "failed", "skipped"],
      member_role: ["pending", "staff", "editorial_admin"],
      onboarding_step: [
        "tour_seen",
        "copied_task",
        "checklist_done",
        "first_run_shown",
        "first_run_closed",
      ],
      outbox_status: [
        "queued",
        "sending",
        "sent",
        "failed",
        "bounced",
        "canceled",
        "dropped",
      ],
      production_role: [
        "writer",
        "layout_artist",
        "cartoonist",
        "photojournalist",
        "broadcast_journalist",
        "videojournalist",
      ],
      report_status: ["submitted", "accepted", "needs_revision"],
      semester: ["1st_sem", "2nd_sem"],
      slot_state: ["awaiting_response", "on_it", "needs_reassignment"],
      task_column: ["to_do", "doing", "for_review", "done"],
      upload_purpose: ["report"],
      upload_status: ["authorized", "validated", "recorded"],
    },
  },
} as const

