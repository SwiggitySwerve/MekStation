export interface ActionState {
  linkId: string | null;
  type: 'copy' | 'toggle' | 'delete' | null;
}
