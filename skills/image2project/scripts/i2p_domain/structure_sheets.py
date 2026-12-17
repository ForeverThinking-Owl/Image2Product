from html import escape
from display import format_number as fmt

def table(head, rows):
    def line(tag, values):
        return "<tr>" + "".join(f"<{tag}>{escape(fmt(v) if isinstance(v, float) else str(v))}</{tag}>"
                                for v in values) + "</tr>"
    return ('<div class="grid"><table><thead>' + line("th", head.split("|")) + "</thead><tbody>" +
            "".join(line("td", row) for row in rows) + "</tbody></table></div>")
