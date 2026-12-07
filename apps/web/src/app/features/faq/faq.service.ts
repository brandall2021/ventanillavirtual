import { HttpClient, HttpParams } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';

export interface FaqCategory {
  id: string; name: string; description: string | null; displayOrder: number; active: boolean;
}
export interface FaqAnswer {
  id: string; version: number; body: string; authoredBy: string; authoredAt: string;
  approvedBy: string | null; approvedAt: string | null; validFrom: string | null; validUntil: string | null;
}
export interface FaqQuestion {
  id: string; categoryId: string; question: string; keywords: string[]; status: 'BORRADOR' | 'APROBADA' | 'PUBLICADA';
  publicationChannel: 'INTERNO'; active: boolean; publishedAnswerId: string | null;
}
export interface FaqQuestionDetail extends FaqQuestion { answers: FaqAnswer[] }
export interface PublishedFaq { id: string; category: string; question: string; answer: string }
export interface FaqPage<T> { items: T[]; total: number; page: number; limit: number }

@Injectable({ providedIn: 'root' })
export class FaqService {
  private readonly http = inject(HttpClient);
  private readonly base = '/api/v1/faq';
  private params(page: number, limit: number, q: string) {
    return new HttpParams().set('page', page).set('limit', limit).set('q', q);
  }
  published(page = 1, q = '') {
    return this.http.get<FaqPage<PublishedFaq>>(`${this.base}/published`,
      { withCredentials: true, params: this.params(page, 20, q) });
  }
  categories(page = 1) {
    return this.http.get<FaqPage<FaqCategory>>(`${this.base}/categories`,
      { withCredentials: true, params: this.params(page, 50, '') });
  }
  questions(page = 1, q = '') {
    return this.http.get<FaqPage<FaqQuestion>>(`${this.base}/questions`,
      { withCredentials: true, params: this.params(page, 20, q) });
  }
  question(id: string) {
    return this.http.get<FaqQuestionDetail>(`${this.base}/questions/${id}`, { withCredentials: true });
  }
  createCategory(body: { name: string; description?: string; displayOrder: number }) {
    return this.http.post<FaqCategory>(`${this.base}/categories`, body, { withCredentials: true });
  }
  updateCategory(id: string, body: Partial<Pick<FaqCategory, 'name' | 'description' | 'displayOrder' | 'active'>>) {
    return this.http.patch<FaqCategory>(`${this.base}/categories/${id}`, body, { withCredentials: true });
  }
  createQuestion(body: { categoryId: string; question: string; keywords: string[] }) {
    return this.http.post<FaqQuestion>(`${this.base}/questions`, body, { withCredentials: true });
  }
  updateQuestion(id: string, body: Partial<Pick<FaqQuestion, 'question' | 'categoryId' | 'keywords' | 'active'>>) {
    return this.http.patch<FaqQuestion>(`${this.base}/questions/${id}`, body, { withCredentials: true });
  }
  draft(questionId: string, body: string) {
    return this.http.post<FaqAnswer>(`${this.base}/questions/${questionId}/answers`, { body }, { withCredentials: true });
  }
  approve(answerId: string, dates: { validFrom?: string; validUntil?: string }) {
    return this.http.post<FaqAnswer>(`${this.base}/answers/${answerId}/approve`, dates, { withCredentials: true });
  }
  publish(questionId: string, answerId: string) {
    return this.http.post<FaqQuestion>(`${this.base}/questions/${questionId}/publish`, { answerId }, { withCredentials: true });
  }
  unpublish(questionId: string) {
    return this.http.post<FaqQuestion>(`${this.base}/questions/${questionId}/unpublish`, {}, { withCredentials: true });
  }
}
