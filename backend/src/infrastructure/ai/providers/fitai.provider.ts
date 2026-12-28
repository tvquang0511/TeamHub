import env from "../../../config/env";
import { ApiError } from "../../../common/errors/ApiError";
import { IAiProvider } from "./ai-provider.interface";

export class FitAiProvider implements IAiProvider {
  readonly name = "fitai";

  private getApiKey(): string {
    return (env.FITAI_API_KEY || process.env.FITAI_API_KEY || "").trim();
  }

  private getBaseUrl(): string {
    return (env.FITAI_BASE_URL || process.env.FITAI_BASE_URL || "https://api-fit.hcmus.edu.vn/v1")
      .trim()
      .replace(/\/+$/, "");
  }

  private getDefaultModel(): string {
    return (env.FITAI_MODEL || process.env.FITAI_MODEL || "Qwen-27B").trim();
  }

  isConfigured(): boolean {
    const key = this.getApiKey();
    return key !== "" && !key.includes("YOUR_FITAI_API_KEY");
  }

  async generateSubtasks(
    title: string,
    description?: string | null,
    customModel?: string,
  ): Promise<string[]> {
    if (!this.isConfigured()) {
      throw new ApiError(400, "AI_CONFIG_ERROR", "FITAI_API_KEY chưa được cấu hình hoặc không hợp lệ");
    }

    const apiKey = this.getApiKey();
    const model = customModel || this.getDefaultModel();
    const endpoint = `${this.getBaseUrl()}/chat/completions`;

    const systemPrompt = `Bạn là Chuyên gia Quản lý Dự án & Tech Lead xuất sắc (Senior Technical Project Manager).
Nhiệm vụ của bạn là phân tích Tiêu đề và Mô tả của một công việc (task/card) và tự động phân rã thành từ 3 đến 5 công việc nhỏ (sub-tasks / checklist items) chính xác, rõ ràng và có thể hành động ngay được bằng Tiếng Việt.

NGUYÊN TẮC PHÂN RÃ CÔNG VIỆC:
1. Theo thứ tự quy trình thực tế: [Khởi tạo/Phân tích] -> [Thực thi/Lập trình/Thiết kế] -> [Kiểm thử/Review/Hoàn thiện].
2. Động từ hành động rõ ràng ở đầu mỗi task (Ví dụ: "Khởi tạo...", "Xây dựng...", "Cấu hình...", "Kiểm thử...", "Tối ưu...").
3. Tránh các từ chung chung vô nghĩa như "Đọc tài liệu", "Tìm hiểu", "Làm bài".
4. Ngắn gọn, súc tích (mỗi sub-task từ 5 - 15 từ).

BẮT BUỘC trả về KẾT QUẢ DUY NHẤT dưới dạng JSON Array các chuỗi ký tự (JSON array of strings), KHÔNG kèm văn bản giải thích hay markdown.`;

    const userPrompt = `Tiêu đề công việc: "${title}"\nMô tả chi tiết: "${description || "Chưa có mô tả chi tiết."}"`;

    const response = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: userPrompt },
        ],
        temperature: 0.3,
        max_tokens: 1000,
      }),
    });

    if (!response.ok) {
      const errText = await response.text();
      throw new ApiError(400, "AI_SERVICE_ERROR", `FIT-AI Provider thất bại (${response.status}): ${errText}`);
    }

    const data = (await response.json()) as any;
    const text = String(data?.choices?.[0]?.message?.content ?? "");
    const cleaned = text.replace(/```json\s*|```\s*/gi, "").trim();
    const start = cleaned.indexOf("[");
    const end = cleaned.lastIndexOf("]");
    const jsonSlice = start >= 0 && end > start ? cleaned.slice(start, end + 1) : cleaned;
    const parsed = JSON.parse(jsonSlice);

    if (Array.isArray(parsed) && parsed.length > 0) {
      return parsed.map((item: unknown) => String(item).trim()).filter(Boolean);
    }

    throw new ApiError(400, "AI_SERVICE_ERROR", "FIT-AI không trả về danh sách sub-tasks hợp lệ");
  }
}
