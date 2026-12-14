location = /paddle-log {
    return 302 /paddle-log/;
}

location ^~ /paddle-log/ {
    alias /www/sites/pingpong.minapp.xin/current/;
    index index.html;
    access_log off;

    sub_filter '<meta name="paddle-telemetry" content="disabled">'
        '<meta name="paddle-telemetry" content="enabled" data-endpoint="/paddle-log/api/paddle-telemetry/v1/batches">';

    location = /paddle-log/estella-first-person {
        return 302 /paddle-log/estella-first-person/;
    }

    location ^~ /paddle-log/estella-first-person/ {
        alias /www/sites/pingpong.minapp.xin/estella-current/estella-first-person/;
    }

    location = /paddle-log/estella-projection {
        return 302 /paddle-log/estella-projection/;
    }

    location ^~ /paddle-log/estella-projection/ {
        alias /www/sites/pingpong.minapp.xin/estella-current/estella-projection/;
    }

    location = /paddle-log/api/paddle-telemetry/v1/sessions {
        limit_except GET { deny all; }
        limit_req zone=pingpong_paddle_log burst=12 nodelay;
        limit_req_status 429;
        proxy_set_header Authorization $http_authorization;
        proxy_cache off;
        proxy_pass http://127.0.0.1:17888/api/paddle-telemetry/v1/sessions;
    }

    location = /paddle-log/api/paddle-telemetry/v1/batches {
        limit_req zone=pingpong_paddle_log burst=12 nodelay;
        limit_req_status 429;
        limit_req_log_level info;
        client_max_body_size 384k;

        proxy_connect_timeout 3s;
        proxy_read_timeout 10s;
        proxy_set_header Authorization "";
        proxy_pass http://127.0.0.1:17888/api/paddle-telemetry/v1/batches;
    }
}
