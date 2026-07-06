import os

# AppSail injects the listen port via this env var; 5000 fallback for local runs
bind = f"0.0.0.0:{os.getenv('X_ZOHO_CATALYST_LISTEN_PORT', '5000')}"
workers = 1          # dev-tier memory is limited; 1 worker is plenty for demo load
timeout = 120        # DBSCAN/IsolationForest on 2000 rows can take a few seconds cold