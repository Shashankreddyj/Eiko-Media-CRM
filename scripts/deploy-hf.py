"""Create the Hugging Face Space, set its secrets and upload the code. Run:  python scripts/deploy-hf.py
Secrets are typed here, on your machine, and sent only to huggingface.co."""
import getpass, os, re, sys
from huggingface_hub import HfApi

api = HfApi()
print("Create a token at https://huggingface.co/settings/tokens (type: Write).")
token = os.environ.get("HF_TOKEN") or getpass.getpass("Hugging Face token (hidden): ").strip()
user = api.whoami(token=token)["name"]
name = os.environ.get("HF_SPACE") or input("Space name [eiko-media-crm]: ").strip() or "eiko-media-crm"
private = (os.environ.get("HF_PRIVATE") or input("Private Space? [y/N]: ")).strip().lower() in ("y", "1", "true")
repo = f"{user}/{name}"

email = os.environ.get("ADMIN_EMAIL") or input("ADMIN_EMAIL (your login): ").strip()
while True:
    pw = os.environ.get("ADMIN_PASSWORD") or getpass.getpass("ADMIN_PASSWORD (10+ chars, upper, lower, digit): ")
    if len(pw) >= 10 and re.search(r"[a-z]", pw) and re.search(r"[A-Z]", pw) and re.search(r"\d", pw): break
    print("Password does not meet the policy, try again.")
optional = {}
for k in ("HUNTER_API_KEY", "BRAVE_SEARCH_API_KEY", "ANTHROPIC_API_KEY"):
    v = os.environ.get(k) or ("" if os.environ.get("HF_NONINTERACTIVE") else getpass.getpass(f"{k} (Enter to skip): ")).strip()
    if v: optional[k] = v

api.create_repo(repo, repo_type="space", space_sdk="docker", private=private, exist_ok=True, token=token)
host = f"{user}-{name}".lower().replace("_", "-") + ".hf.space"
secrets = {"ADMIN_EMAIL": email, "ADMIN_PASSWORD": pw, "APP_URL": f"https://{host}", **optional}
for k, v in secrets.items():
    api.add_space_secret(repo, k, v, token=token)
print("Secrets set:", ", ".join(secrets))

api.upload_folder(repo_id=repo, repo_type="space", folder_path=".", token=token,
    ignore_patterns=["**/node_modules/**", ".git/**", "client/dist/**", "data/**", "**/*.db", "**/*.db-*", "uploads/**", "backups/**", "tests/**", "tests-local/**", "*.docx", ".env", "scripts/deploy-hf.py", ".claude/**"],
    commit_message="Deploy Eiko Media CRM")
print(f"\nUploaded. It builds from the Dockerfile (a few minutes).\nSpace: https://huggingface.co/spaces/{repo}\nApp:   https://{host}")
