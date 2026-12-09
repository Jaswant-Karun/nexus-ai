from __future__ import annotations

from providers.base import ProviderError
from providers.client import complete as gateway_complete, embed_texts as gateway_embed_texts
from schemas.generation import EmbeddingRequest, EmbeddingResponse, GenerationRequest, GenerationResponse


def build_generation_response(request: GenerationRequest) -> GenerationResponse:
    messages: list[dict[str, str]] = []
    if request.context:
        messages.append({
            "role": "system",
            "content": "Context:\n" + "\n".join(request.context[:5]),
        })
    messages.append({"role": "user", "content": request.prompt.strip()})

    resp = gateway_complete(
        messages=messages,
        model=request.model or "auto",
        task_type="general",
        temperature=0.3,
        max_tokens=1024,
    )
    confidence = min(0.98, 0.78 + len(request.context) * 0.04)
    return GenerationResponse(
        model=resp.model,
        answer=resp.content,
        tokens_used=resp.usage.total_tokens,
        confidence=round(confidence, 2),
        source=f"nexus-ai-service:{resp.provider}",
    )


def build_embedding_response(request: EmbeddingRequest) -> EmbeddingResponse:
    res = gateway_embed_texts([request.text], model=request.model or "auto")
    vector = res.embeddings[0] if res.embeddings else []
    return EmbeddingResponse(
        model=res.model,
        vector=vector,
        dimensions=len(vector),
    )