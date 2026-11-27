import { Injectable } from '@angular/core';
import { BehaviorSubject } from 'rxjs';

export type SiteDialogType = 'alert' | 'confirm' | 'prompt';

export interface SiteDialogOptions {
  title?: string;
  confirmText?: string;
  cancelText?: string;
  placeholder?: string;
  defaultValue?: string;
}

export interface SiteDialogRequest {
  type: SiteDialogType;
  message: string;
  title: string;
  confirmText: string;
  cancelText: string;
  placeholder: string;
  defaultValue: string;
}

interface SiteDialogState extends SiteDialogRequest {
  resolve: (value: boolean | string | null | void) => void;
}

@Injectable({ providedIn: 'root' })
export class SiteDialogService {
  private readonly defaultTitle = 'Подтвердите действие';
  private readonly stateSubject = new BehaviorSubject<SiteDialogState | null>(null);

  readonly state$ = this.stateSubject.asObservable();

  alert(message: string, options: SiteDialogOptions = {}): Promise<void> {
    return this.openDialog('alert', message, options).then(() => undefined);
  }

  confirm(message: string, options: SiteDialogOptions = {}): Promise<boolean> {
    return this.openDialog('confirm', message, options).then((result) => Boolean(result));
  }

  prompt(message: string, options: SiteDialogOptions = {}): Promise<string | null> {
    return this.openDialog('prompt', message, options).then((result) => {
      if (typeof result !== 'string') {
        return null;
      }
      return result;
    });
  }

  resolve(value: boolean | string | null | void): void {
    const state = this.stateSubject.getValue();
    if (!state) {
      return;
    }

    this.stateSubject.next(null);
    state.resolve(value);
  }

  getCurrentState(): SiteDialogRequest | null {
    const state = this.stateSubject.getValue();
    if (!state) {
      return null;
    }

    const { resolve: _resolve, ...request } = state;
    return request;
  }

  private openDialog(
    type: SiteDialogType,
    message: string,
    options: SiteDialogOptions
  ): Promise<boolean | string | null | void> {
    return new Promise((resolve) => {
      const state: SiteDialogState = {
        type,
        message,
        title: options.title || this.defaultTitle,
        confirmText: options.confirmText || 'OK',
        cancelText: options.cancelText || 'Отмена',
        placeholder: options.placeholder || '',
        defaultValue: options.defaultValue || '',
        resolve,
      };

      this.stateSubject.next(state);
    });
  }
}
