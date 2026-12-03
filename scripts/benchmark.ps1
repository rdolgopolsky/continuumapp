$ErrorActionPreference = 'Stop'
$body = @{
    model = 'qwen3.5:9b'
    messages = @(@{role='user';content='Explain in four sentences why CSS Grid is useful for application layouts.'})
    stream = $false
    think = $false
    keep_alive = '2m'
    options = @{num_ctx=8192;num_predict=128}
} | ConvertTo-Json -Depth 5 -Compress
$result = Invoke-RestMethod http://127.0.0.1:11434/api/chat -Method Post -ContentType application/json -Body $body -TimeoutSec 150
$loaded = (Invoke-RestMethod http://127.0.0.1:11434/api/ps).models | Where-Object name -eq $result.model
[pscustomobject]@{
    Model = $result.model
    Context = $loaded.context_length
    Tokens = $result.eval_count
    GenerationSeconds = $result.eval_duration/1e9
    TokensPerSecond = $result.eval_count/($result.eval_duration/1e9)
    TotalSeconds = $result.total_duration/1e9
    LoadSeconds = $result.load_duration/1e9
    VramGiB = $loaded.size_vram/1GB
}

