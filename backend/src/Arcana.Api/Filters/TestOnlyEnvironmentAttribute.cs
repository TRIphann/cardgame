using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.Filters;

namespace Arcana.Api.Filters;

/// <summary>
/// Restricts a controller to non-production contexts: Development,
/// or the ephemeral CI mode (Firestore:UseInMemoryRepository=true),
/// or an explicit ARCANA_ENABLE_TEST_ENDPOINTS=true opt-in.
/// In Production every action returns 404 so the test surface is
/// not even discoverable.
/// </summary>
[AttributeUsage(AttributeTargets.Class, Inherited = false)]
public sealed class TestOnlyEnvironmentAttribute : Attribute, IAsyncActionFilter
{
    public async Task OnActionExecutionAsync(ActionExecutingContext context, ActionExecutionDelegate next)
    {
        var env = context.HttpContext.RequestServices.GetService<IWebHostEnvironment>();
        var config = context.HttpContext.RequestServices.GetService<IConfiguration>();
        var inMemory = config?.GetValue<bool?>("Firestore:UseInMemoryRepository") ?? false;
        var optIn = string.Equals(
            Environment.GetEnvironmentVariable("ARCANA_ENABLE_TEST_ENDPOINTS"), "true",
            StringComparison.OrdinalIgnoreCase);

        if (env?.IsDevelopment() == true || inMemory || optIn)
        {
            await next();
            return;
        }

        context.Result = new NotFoundResult();
    }
}
